import { Prisma } from "../../generated/prisma/client.js";
import { dhakaDay, startOfDhakaDay } from "./daytime.js";
import { prisma } from "./prisma.js";

/** What customers paid for since a moment: every SMS that went out, every call somebody picked up, every order by area that is done and every monthly fee. One row for each. */
export const soldSince = (from: Date) => Prisma.sql`(
  SELECT "businessId", "apiKeyId", "claimedAt", parts AS sms, 0 AS calls, price, cost FROM sms
  WHERE status = 'SENT' AND NOT "isTest" AND "claimedAt" >= ${from}
  UNION ALL
  SELECT "businessId", "apiKeyId", "claimedAt", 0 AS sms, 1 AS calls, price, cost FROM calls
  WHERE status = 'ANSWERED' AND NOT "isTest" AND "claimedAt" >= ${from}
  UNION ALL
  SELECT "businessId", NULL::uuid, "settledAt", CASE channel WHEN 'SMS' THEN reached ELSE 0 END, CASE channel WHEN 'CALL' THEN reached ELSE 0 END, spent, cost
  FROM area_orders WHERE status = 'DONE' AND "settledAt" >= ${from}
  UNION ALL
  SELECT "businessId", NULL::uuid, "createdAt", 0, 0, -amount, 0 FROM wallet_entries WHERE kind = 'FEE' AND "createdAt" >= ${from}
) AS sold`;

interface Sold {
  /** 2027-01-31, or only 2027-01 for a whole month */
  time: string;
  /** Parts, the way they are charged */
  sms: number;
  calls: number;
  sales: Prisma.Decimal;
  cost: Prisma.Decimal;
}

const NOTHING = { sms: 0, calls: 0, sales: new Prisma.Decimal(0), cost: new Prisma.Decimal(0) };

async function soldPer(format: "YYYY-MM-DD" | "YYYY-MM", times: string[], from: Date, only: Prisma.Sql): Promise<Sold[]> {
  const rows = await prisma.$queryRaw<Sold[]>`
    SELECT to_char("claimedAt" AT TIME ZONE 'Asia/Dhaka', ${format}) AS time, SUM(sms)::int AS sms, SUM(calls)::int AS calls, SUM(price) AS sales, SUM(cost) AS cost
    FROM ${soldSince(from)} ${only} GROUP BY 1`;
  return times.map((time) => ({ ...NOTHING, ...rows.find((row) => row.time === time), time }));
}

const DAY = 86_400_000;
const DAYS = 7;

/** The last seven days in Bangladesh, the oldest first. Without `only` for all customers together. */
export function soldPerDay(only = Prisma.empty) {
  const days = Array.from({ length: DAYS }, (_, index) => dhakaDay(new Date(Date.now() - (DAYS - 1 - index) * DAY)));
  return soldPer("YYYY-MM-DD", days, startOfDhakaDay(new Date(Date.now() - (DAYS - 1) * DAY)), only);
}

const MONTHS = 6;

/** The last six months in Bangladesh, the oldest first */
export function soldPerMonth(only: Prisma.Sql) {
  const [year = 0, month = 0] = dhakaDay().split("-").map(Number);
  const months = Array.from({ length: MONTHS }, (_, index) => new Date(Date.UTC(year, month - MONTHS + index, 1)).toISOString().slice(0, 7));
  return soldPer("YYYY-MM", months, new Date(`${months[0]}-01T00:00:00+06:00`), only);
}
