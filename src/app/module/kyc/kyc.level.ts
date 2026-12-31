import type { AccountLevel } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { startOfDhakaDay } from "../../lib/daytime.js";
import type { Tx } from "../../lib/prisma.js";

/** Until the business papers are checked. Long SMS count for every part. */
export const DAILY_SMS = 1000;

/** Money and real SMS are only for people who showed us their NID. */
export function requireVerified({ level }: { level: AccountLevel }) {
  if (level === "STARTER") throw new AppError("KYC_NEEDED");
}

/**
 * Refuses more SMS than this customer may send on one day. Call it after the SMS are written down and moveMoney() ran in the
 * same transaction: that one locks the customer, so requests at the same moment are looked at one after the other.
 */
export async function checkDailySms(tx: Tx, businessId: string) {
  const { level } = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { level: true } });
  if (level === "FULL") return;
  const { _sum } = await tx.sms.aggregate({
    where: { businessId, isTest: false, createdAt: { gte: startOfDhakaDay() }, status: { notIn: ["REFUSED", "STOPPED", "CANCELLED"] } },
    _sum: { parts: true },
  });
  if ((_sum.parts ?? 0) > DAILY_SMS) throw new AppError("SMS_LIMIT");
}
