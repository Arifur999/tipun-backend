import { Prisma, type Sms } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { prisma } from "../../lib/prisma.js";
import { RATES } from "../../lib/rates.js";
import { sms as supplier, type SmsResult } from "../../lib/sms.js";
import { logger } from "../../shared/logger.js";
import { moveMoney } from "../wallet/wallet.money.js";
import { countParts } from "./sms.text.js";

export const priceOf = (parts: number) => RATES.sms.times(parts);

/** Writes down that an SMS did not go out. One that belongs to no campaign gives its money back at once, a campaign does that at the end. */
async function refuse(sms: Pick<Sms, "id" | "businessId" | "campaignId" | "price">, problem: string) {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.sms.updateMany({ where: { id: sms.id, status: "SENDING" }, data: { status: "REFUSED", problem } });
    if (count > 0 && !sms.campaignId) await moveMoney(tx, { businessId: sms.businessId, kind: "REFUND", amount: sms.price, reference: `refund:sms:${sms.id}` });
  });
}

/**
 * Hands one claimed SMS to the supplier and writes down what came of it. When the supplier does not answer, we cannot know
 * whether it went out. We never send it again, because two of the same SMS are worse than one that is missing, and we do not charge for it.
 */
export async function handOver(sms: Sms) {
  let result: SmsResult;
  try {
    result = await supplier.deliver(sms.phone, sms.text);
  } catch (error) {
    logger.error(`No answer from the supplier for SMS ${sms.id}`, error);
    result = { state: "REFUSED", problem: "NO_ANSWER" };
  }
  const claimed = { id: sms.id, status: "SENDING" as const };
  if (result.state === "SENT") await prisma.sms.updateMany({ where: claimed, data: { status: "SENT", supplierRef: result.supplierRef, sentAt: new Date() } });
  else if (result.state === "REFUSED") await refuse(sms, result.problem);
  else if (sms.campaignId) await prisma.sms.updateMany({ where: claimed, data: { status: "QUEUED", claimedAt: null } });
  else await refuse(sms, "BUSY");
  return result.state;
}

/** Sends one SMS on its own right now and charges for it. */
export async function sendOne(sms: { businessId: string; phone: string; name: string | null; text: string; linkCode: string | null }) {
  const parts = countParts(sms.text);
  const price = priceOf(parts);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.sms.create({ data: { ...sms, parts, price, status: "SENDING", claimedAt: new Date() } });
    await moveMoney(tx, { businessId: sms.businessId, kind: "SMS", amount: price.negated(), reference: `sms:${created.id}` });
    return created;
  });
  if ((await handOver(row)) !== "SENT") throw new AppError("SMS_NOT_SENT");
}

/** Our server stopped in the middle of sending these. */
export async function giveUpOnStuck(now: Date) {
  const stuck = await prisma.sms.findMany({
    where: { status: "SENDING", claimedAt: { lt: new Date(now.getTime() - 10 * 60_000) } },
    select: { id: true, businessId: true, campaignId: true, price: true },
    take: 500,
  });
  for (const sms of stuck) await refuse(sms, "NO_ANSWER");
}

export const totalOf = (prices: Prisma.Decimal[]) => prices.reduce((sum, price) => sum.plus(price), new Prisma.Decimal(0));
