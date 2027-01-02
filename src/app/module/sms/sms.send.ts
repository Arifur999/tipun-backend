import { Prisma, type Sms } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { inBackground } from "../../lib/background.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { rateFor, type Rate } from "../../lib/prices.js";
import { surely } from "../../lib/surely.js";
import { sms as supplier, type SmsResult } from "../../lib/sms.js";
import { logger } from "../../shared/logger.js";
import { giveBack, spend } from "../apikey/apikey.spend.js";
import { checkDailySms } from "../kyc/kyc.level.js";
import { findQuiet } from "../safety/safety.quiet.js";
import { spendToday, unspendToday } from "../safety/safety.spend.js";
import { takeFee } from "../wallet/wallet.fee.js";
import { moveMoney } from "../wallet/wallet.money.js";
import { tell } from "../webhook/webhook.events.js";
import { refOf } from "./sms.ref.js";
import { countParts } from "./sms.text.js";

const MINUTE = 60_000;
/** How long an SMS of a customer's software may wait, for a busy supplier or for our own server. After that the news in it is old. */
const MAX_WAIT = 5 * MINUTE;

/** What an SMS of so many parts costs the customer, and what it costs us */
export const priceOf = (parts: number, { sell, buy }: Rate) => ({ price: sell.times(parts), cost: buy.times(parts) });

/** An SMS under the name of the business has a price of its own. */
export const smsRate = (businessId: string, sender?: string | null) => rateFor(businessId, sender ? "BRAND_SMS" : "SMS");

/** The customer's server hears what became of an SMS their software sent. A code has no id they know. */
const isReported = (sms: Sms) => sms.apiKeyId !== null && !sms.isCode;
const report = (tx: Tx, sms: Sms, event: "sms.sent" | "sms.failed") => tell(tx, sms.businessId, event, { id: refOf("sms", sms), to: sms.phone.slice(3) });

async function markSent(sms: Sms, supplierRef: string) {
  const change = { where: { id: sms.id, status: "SENDING" as const }, data: { status: "SENT" as const, supplierRef, sentAt: new Date() } };
  if (!isReported(sms)) return prisma.sms.updateMany(change);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.sms.updateMany(change);
    if (count > 0) await report(tx, sms, "sms.sent");
  });
}

/** Writes down that an SMS did not go out. One that belongs to no campaign gives its money back at once, a campaign does that at the end. */
async function refuse(sms: Sms, problem: string) {
  const change = { where: { id: sms.id, status: "SENDING" as const }, data: { status: "REFUSED" as const, problem } };
  if (sms.campaignId) return void (await prisma.sms.updateMany(change));
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.sms.updateMany(change);
    if (count === 0) return;
    if (sms.apiKeyId) await giveBack(tx, sms.apiKeyId, sms);
    if (sms.price.gt(0)) {
      await moveMoney(tx, { businessId: sms.businessId, kind: "REFUND", amount: sms.price, reference: `refund:sms:${sms.id}` });
      await unspendToday(tx, sms.businessId, sms.price, sms.createdAt);
    }
    if (isReported(sms)) await report(tx, sms, "sms.failed");
  });
}

/** A name can be taken away while an SMS under it still waits. Then it does not go out at all. */
const mayUseName = async ({ businessId, sender }: Sms) => !sender || (await prisma.business.count({ where: { id: businessId, senderName: sender } })) > 0;

/**
 * Hands one claimed SMS to the supplier and writes down what came of it. When the supplier does not answer, we cannot know
 * whether it went out. We never send it again, because two of the same SMS are worse than one that is missing, and we do not charge for it.
 * With `mayWait` an SMS goes back in line when the supplier is busy.
 */
export async function handOver(sms: Sms, { mayWait }: { mayWait: boolean }) {
  let result: SmsResult;
  try {
    if (!(await mayUseName(sms))) result = { state: "REFUSED", problem: "SENDER_NOT_ON" };
    else result = await (sms.isTest ? supplier.pretend : supplier.deliver)(sms.phone, sms.text, sms.sender);
  } catch (error) {
    logger.error(`No answer from the supplier for SMS ${sms.id}`, error);
    result = { state: "REFUSED", problem: "NO_ANSWER" };
  }
  if (result.state === "SENT") {
    const { supplierRef } = result;
    await surely(`SMS ${sms.id}`, () => markSent(sms, supplierRef));
  } else if (result.state === "REFUSED") await refuse(sms, result.problem);
  else if (mayWait) await prisma.sms.updateMany({ where: { id: sms.id, status: "SENDING" }, data: { status: "QUEUED", claimedAt: null } });
  else await refuse(sms, "BUSY");
  return result.state;
}

interface Payment {
  businessId: string;
  price: Prisma.Decimal;
  /** What it is for, as in moveMoney() */
  reference: string;
  /** When they go out, if not now */
  plannedFor?: Date;
}

/**
 * Takes the price of SMS that were just written down. Refuses it while the customer has stopped all sending,
 * and when it is more than they may send or want to spend on one day. The first one of a month takes the monthly fee along.
 */
export async function payFor(tx: Tx, { businessId, price, reference, plannedFor }: Payment) {
  await takeFee(tx, businessId);
  await moveMoney(tx, { businessId, kind: "SMS", amount: price.negated(), reference });
  await spendToday(tx, businessId, price);
  await checkDailySms(tx, businessId, plannedFor);
}

const FREE = { price: new Prisma.Decimal(0), cost: new Prisma.Decimal(0) };

interface OneSms {
  businessId: string;
  phone: string;
  text: string;
  /** The name it goes out under, if not our usual number */
  sender?: string | null;
  name?: string | null;
  linkCode?: string | null;
}

/**
 * Sends one SMS right now, charges for it and waits for the supplier. With a `code` in it, it counts for that API key,
 * and we store `kept` instead of the text.
 */
export async function sendOne(sms: OneSms, code?: { keyId: string; kept: string }) {
  const parts = countParts(sms.text);
  const { price, cost } = priceOf(parts, await smsRate(sms.businessId, sms.sender));
  const row = await prisma.$transaction(async (tx) => {
    const about = { text: code?.kept ?? sms.text, apiKeyId: code?.keyId, isCode: Boolean(code) };
    const created = await tx.sms.create({ data: { ...sms, ...about, parts, price, cost, status: "SENDING", claimedAt: new Date() } });
    if (code) await spend(tx, code.keyId, price);
    await payFor(tx, { businessId: sms.businessId, price, reference: `sms:${created.id}` });
    return created;
  });
  if ((await handOver({ ...row, text: sms.text }, { mayWait: false })) === "SENT") return row;
  throw new AppError("SMS_NOT_SENT");
}

/** Hands over an SMS that waits in line. Does nothing when someone else already took it. */
async function sendNow(id: string) {
  const [claimed] = await prisma.sms.updateManyAndReturn({ where: { id, status: "QUEUED" }, data: { status: "SENDING", claimedAt: new Date() } });
  if (claimed) await handOver(claimed, { mayWait: true });
}

/** Puts one SMS of a customer's software in line and charges for it. It leaves right after, without the customer waiting for our supplier. */
export async function queueOne(sms: OneSms & { apiKeyId: string; onceKey: string | null; isTest: boolean }) {
  const parts = countParts(sms.text);
  const { price, cost } = sms.isTest ? FREE : priceOf(parts, await smsRate(sms.businessId, sms.sender));
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.sms.create({ data: { ...sms, parts, price, cost } });
    if (sms.isTest) return created;
    await spend(tx, sms.apiKeyId, price);
    await payFor(tx, { businessId: sms.businessId, price, reference: `sms:${created.id}` });
    return created;
  });
  inBackground("Sending an SMS", () => sendNow(row.id));
  return row;
}

/** Sends what is still in line, because the supplier was busy or our server stopped. New ones are left to whoever just put them there. */
export async function sendWaiting() {
  const now = Date.now();
  const claimed = await prisma.$queryRaw<Sms[]>`
    UPDATE sms SET status = 'SENDING', "claimedAt" = now() WHERE id IN (
      SELECT id FROM sms WHERE "campaignId" IS NULL AND status = 'QUEUED' AND "createdAt" < ${new Date(now - 3000)}
      ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED
    ) RETURNING *`;
  const isQuiet = await findQuiet(claimed.map(({ businessId }) => businessId));
  const settle = (sms: Sms) => {
    if (isQuiet(sms.businessId) && !sms.isTest) return refuse(sms, "SENDING_STOPPED");
    return now - sms.createdAt.getTime() >= MAX_WAIT ? refuse(sms, "TOO_LATE") : handOver(sms, { mayWait: true });
  };
  await Promise.all(claimed.map(settle));
}

/** Our server stopped in the middle of sending these. */
export async function giveUpOnStuck() {
  const stuck = await prisma.sms.findMany({ where: { status: "SENDING", claimedAt: { lt: new Date(Date.now() - 10 * MINUTE) } }, take: 500 });
  for (const sms of stuck) await refuse(sms, "NO_ANSWER");
}

export const totalOf = (prices: Prisma.Decimal[]) => prices.reduce((sum, price) => sum.plus(price), new Prisma.Decimal(0));
