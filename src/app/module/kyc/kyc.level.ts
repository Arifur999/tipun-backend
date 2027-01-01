import type { AccountLevel, SmsStatus } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { NIGHT, startOfDhakaDay } from "../../lib/daytime.js";
import { prisma, type Tx } from "../../lib/prisma.js";

/** Until the business papers are checked. Long SMS count for every part. */
export const DAILY_SMS = 1000;
const DAY = 86_400_000;

/** Money and real SMS are only for people who showed us their NID. */
export function requireVerified({ level }: { level: AccountLevel }) {
  if (level === "STARTER") throw new AppError("KYC_NEEDED");
}

/**
 * Refuses real SMS before the NID is checked, and more of them than this customer may send on one day. An SMS counts for the day
 * it went out, and while it still waits for the day it is planned for. Call it after the SMS are written down and moveMoney() ran
 * in the same transaction: that one locks the customer, so requests at the same moment are looked at one after the other.
 */
export async function checkDailySms(tx: Tx, businessId: string, plannedFor = new Date()) {
  const business = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { level: true } });
  requireVerified(business);
  if (business.level === "FULL") return;
  const from = startOfDhakaDay(plannedFor);
  const until = new Date(from.getTime() + DAY);
  const [row] = await tx.$queryRaw<{ parts: number }[]>`
    SELECT COALESCE(SUM(parts), 0)::int AS parts FROM sms LEFT JOIN campaigns ON campaigns.id = sms."campaignId"
    WHERE sms."businessId" = ${businessId}::uuid AND NOT "isTest" AND sms.status NOT IN ('REFUSED', 'STOPPED', 'CANCELLED')
      AND (("claimedAt" >= ${from} AND "claimedAt" < ${until}) OR ("claimedAt" IS NULL
        AND COALESCE("startAt" + ${NIGHT}::int * interval '1 hour', sms."createdAt") >= ${from}
        AND COALESCE("startAt" + ${NIGHT}::int * interval '1 hour', sms."createdAt") < ${until}))`;
  if ((row?.parts ?? 0) > DAILY_SMS) throw new AppError("SMS_LIMIT");
}

/** The same limit for one order by area, before anyone puts work into it. */
export function requireRoom(people: number, { level }: { level: AccountLevel }) {
  if (level !== "FULL" && people > DAILY_SMS) throw new AppError("SMS_LIMIT");
}

/** And for all orders by area a customer says yes to on one day. Call it like checkDailySms, after the yes is written down and moveMoney() ran. */
export async function checkDailyArea(tx: Tx, businessId: string) {
  const { level } = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { level: true } });
  if (level === "FULL") return;
  const { _sum } = await tx.areaOrder.aggregate({
    where: { businessId, acceptedAt: { gte: startOfDhakaDay() }, status: { in: ["ACCEPTED", "DONE"] } },
    _sum: { offerPeople: true },
  });
  if ((_sum.offerPeople ?? 0) > DAILY_SMS) throw new AppError("SMS_LIMIT");
}

/** Calls of a customer's own software, until the business papers are checked. Campaigns call only people who got an SMS, and those are counted already. */
export const DAILY_CALLS = 1000;

/** Like checkDailySms, for a call that was just written down. */
export async function checkDailyCalls(tx: Tx, businessId: string) {
  const business = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { level: true } });
  requireVerified(business);
  if (business.level === "FULL") return;
  const count = await tx.call.count({
    where: { businessId, isTest: false, campaignId: null, createdAt: { gte: startOfDhakaDay() }, status: { not: "REFUSED" } },
  });
  if (count > DAILY_CALLS) throw new AppError("CALL_LIMIT");
}

const LEFT_US: SmsStatus[] = ["SENDING", "SENT"];

/**
 * How many more this customer may send today, or null when there is no such limit. Campaigns ask for it in every round: one that
 * was paused, or did not get done yesterday, may meet a day that is full already. The rest of it then waits for tomorrow.
 */
export async function roomToday(businessId: string, db: Tx = prisma) {
  const { level } = await db.business.findUniqueOrThrow({ where: { id: businessId }, select: { level: true } });
  if (level === "FULL") return null;
  const { _sum } = await db.sms.aggregate({
    where: { businessId, isTest: false, claimedAt: { gte: startOfDhakaDay() }, status: { in: LEFT_US } },
    _sum: { parts: true },
  });
  return Math.max(0, DAILY_SMS - (_sum.parts ?? 0));
}
