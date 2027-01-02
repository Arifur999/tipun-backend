import { Prisma, type Call } from "../../../generated/prisma/client.js";
import { inBackground } from "../../lib/background.js";
import { calls as supplier, MAX_CALL_SECONDS, type CallEnd, type CallResult } from "../../lib/call.js";
import { isDaytime } from "../../lib/daytime.js";
import { rateFor } from "../../lib/prices.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { surely } from "../../lib/surely.js";
import { logger } from "../../shared/logger.js";
import { giveBack, spend } from "../apikey/apikey.spend.js";
import { checkDailyCalls } from "../kyc/kyc.level.js";
import { saveReply, stopPerson } from "../reply/reply.save.js";
import { findQuiet } from "../safety/safety.quiet.js";
import { spendToday, unspendToday } from "../safety/safety.spend.js";
import { takeFee } from "../wallet/wallet.fee.js";
import { moveMoney } from "../wallet/wallet.money.js";
import { tell } from "../webhook/webhook.events.js";
import { CAMPAIGN_KEYS, keysOf } from "./call.keys.js";
import { viewOf } from "./call.view.js";

const MINUTE = 60_000;
/** How long a call of a customer's software may wait for a free line */
const MAX_WAIT = 5 * MINUTE;

/** Takes the most that calls can cost, and the monthly fee if they are the first thing in a month. They have to be written down already. */
export async function payForCalls(tx: Tx, businessId: string, price: Prisma.Decimal, reference: string) {
  await takeFee(tx, businessId);
  await moveMoney(tx, { businessId, kind: "CALL", amount: price.negated(), reference });
  await spendToday(tx, businessId, price);
}

/** Only calls that somebody picked up cost money. A campaign gives the rest back at its end. */
async function payBack(tx: Tx, call: Call) {
  if (call.campaignId || call.price.isZero()) return;
  if (call.apiKeyId) await giveBack(tx, call.apiKeyId, call);
  await moveMoney(tx, { businessId: call.businessId, kind: "REFUND", amount: call.price, reference: `refund:call:${call.id}` });
  await unspendToday(tx, call.businessId, call.price, call.createdAt);
}

/** In a campaign a key is an answer to the SMS. */
async function takeAnswer(tx: Tx, { smsId, pressed }: Call) {
  const answer = CAMPAIGN_KEYS[pressed ?? ""];
  if (!smsId || !answer) return;
  const sms = await tx.sms.findUniqueOrThrow({ where: { id: smsId } });
  if (answer === "STOP") await stopPerson(tx, sms);
  else await saveReply(tx, sms, answer);
}

/** Writes down how a call ended, once. */
async function finish(id: string, end: Pick<Prisma.CallUpdateManyMutationInput, "status" | "seconds" | "pressed" | "problem">) {
  await prisma.$transaction(async (tx) => {
    const [call] = await tx.call.updateManyAndReturn({ where: { id, status: "CALLING" }, data: { ...end, endedAt: new Date() } });
    if (!call) return;
    if (call.status === "ANSWERED") await takeAnswer(tx, call);
    else await payBack(tx, call);
    if (call.apiKeyId) await tell(tx, call.businessId, "call.ended", viewOf(call));
  });
}

const refuse = (id: string, problem: string) => finish(id, { status: "REFUSED", problem });

/**
 * The supplier tells what became of a call. A key we did not ask for means nothing. Some tell it long after we gave up on the call:
 * then the money stays where it is, but what the person pressed still counts.
 */
export async function endCall(id: string, { answered, seconds, pressed }: CallEnd) {
  if (!answered) return finish(id, { status: "MISSED" });
  const call = await prisma.call.findUnique({ where: { id } });
  const known = call && pressed && keysOf(call).includes(pressed) ? pressed : null;
  if (call?.problem === "NO_RESULT") return prisma.$transaction((tx) => takeAnswer(tx, { ...call, pressed: known }));
  // The customer pays for one minute at most, so a longer call costs us money
  if (seconds > MAX_CALL_SECONDS + 1) logger.error(`The supplier let call ${id} run for ${seconds} seconds`);
  await finish(id, { status: "ANSWERED", seconds: Math.min(MAX_CALL_SECONDS, Math.max(0, Math.round(seconds))), pressed: known });
}

export const soundOf = async (voiceId: string | null) => {
  const voice = voiceId ? await prisma.voice.findFirst({ where: { id: voiceId, status: "APPROVED" }, select: { audio: true } }) : null;
  return voice && Buffer.from(voice.audio);
};

/**
 * Hands one claimed call to the supplier. Like an SMS it is never tried again without a clear answer, because nobody wants
 * the same call twice. When all lines are busy it goes back in line.
 */
export async function placeCall(call: Call, sound: Buffer | null) {
  if (!sound && !call.isTest) return refuse(call.id, "NO_SOUND");
  let result: CallResult;
  try {
    const order = { id: call.id, to: call.phone, sound: sound ?? Buffer.alloc(0), keys: keysOf(call), maxSeconds: MAX_CALL_SECONDS };
    result = await (call.isTest ? supplier.pretend : supplier.place)(order);
  } catch (error) {
    logger.error(`No answer from the supplier for call ${call.id}`, error);
    result = { state: "REFUSED", problem: "NO_ANSWER" };
  }
  if (result.state === "REFUSED") return refuse(call.id, result.problem);
  const isStillOurs = { id: call.id, status: "CALLING" as const };
  if (result.state === "BUSY") return void (await prisma.call.updateMany({ where: isStillOurs, data: { status: "QUEUED", claimedAt: null } }));
  const { supplierRef, end } = result;
  await surely(`Call ${call.id}`, async () => {
    await prisma.call.updateMany({ where: { id: call.id }, data: { supplierRef } });
    if (end) await endCall(call.id, end);
  });
}

/** Why a phone may not ring at this moment. It was all fine when the request came in, but a call can wait for minutes. */
async function obstacleTo({ isTest, businessId, phone }: Call) {
  if (isTest) return null;
  if (!isDaytime(new Date())) return "NIGHT";
  return (await prisma.stoppedNumber.count({ where: { businessId, phone } })) > 0 ? "PERSON_STOPPED" : null;
}

/** Makes one claimed call of a customer's software. */
async function callOne(call: Call) {
  const obstacle = await obstacleTo(call);
  return obstacle ? refuse(call.id, obstacle) : placeCall(call, await soundOf(call.voiceId));
}

async function callNow(id: string) {
  const [claimed] = await prisma.call.updateManyAndReturn({ where: { id, status: "QUEUED" }, data: { status: "CALLING", claimedAt: new Date() } });
  if (claimed) await callOne(claimed);
}

export interface NewCall {
  businessId: string;
  apiKeyId: string;
  onceKey: string | null;
  isTest: boolean;
  phone: string;
  voiceId: string | null;
  keys: Record<string, string>;
}

const FREE = { price: new Prisma.Decimal(0), cost: new Prisma.Decimal(0) };

/** Puts one call of a customer's software in line and takes the price of a minute. The phone rings right after, without the customer waiting for our supplier. */
export async function queueCall(call: NewCall) {
  const { sell, buy } = await rateFor(call.businessId, "CALL_MINUTE");
  const { price, cost } = call.isTest ? FREE : { price: sell, cost: buy };
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.call.create({ data: { ...call, price, cost } });
    if (call.isTest) return created;
    await spend(tx, call.apiKeyId, price);
    await payForCalls(tx, call.businessId, price, `call:${created.id}`);
    await checkDailyCalls(tx, call.businessId);
    return created;
  });
  inBackground("Making a call", () => callNow(row.id));
  return row;
}

/** Makes the calls of customers' software that still wait, because all lines were busy or our server stopped. */
export async function callWaiting() {
  const now = Date.now();
  const claimed = await prisma.$queryRaw<Call[]>`
    UPDATE calls SET status = 'CALLING', "claimedAt" = now() WHERE id IN (
      SELECT id FROM calls WHERE "campaignId" IS NULL AND status = 'QUEUED' AND "createdAt" < ${new Date(now - 3000)}
      ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED
    ) RETURNING *`;
  const isQuiet = await findQuiet(claimed.map(({ businessId }) => businessId));
  const settle = async (call: Call) => {
    if (isQuiet(call.businessId) && !call.isTest) return refuse(call.id, "SENDING_STOPPED");
    return now - call.createdAt.getTime() >= MAX_WAIT ? refuse(call.id, "TOO_LATE") : callOne(call);
  };
  await Promise.all(claimed.map(settle));
}

/** The supplier never said what became of these. */
export async function giveUpOnLost() {
  const lost = await prisma.call.findMany({
    where: { status: "CALLING", claimedAt: { lt: new Date(Date.now() - 10 * MINUTE) } },
    select: { id: true },
    take: 500,
  });
  for (const { id } of lost) await refuse(id, "NO_RESULT");
}
