import { Prisma } from "../../generated/prisma/client.js";
import { dhakaDay } from "./daytime.js";
import type { Tx } from "./prisma.js";

/** Both tables have "dailyLimit", "spentToday" and "spentOn". Only this file changes the last two. */
const TABLES = { key: Prisma.raw("api_keys"), business: Prisma.raw("businesses") };

export interface Spender {
  what: keyof typeof TABLES;
  id: string;
}

/**
 * Counts what someone spends on one day in Bangladesh and says whether it still fits in their limit. The check and the change
 * are one database statement, so many requests at the same moment cannot go over the limit together.
 */
export async function countSpending(tx: Tx, { what, id }: Spender, amount: Prisma.Decimal) {
  const today = dhakaDay();
  const changed = await tx.$executeRaw`
    UPDATE ${TABLES[what]} SET "spentToday" = CASE WHEN "spentOn" = ${today}::date THEN "spentToday" ELSE 0 END + ${amount}, "spentOn" = ${today}::date
    WHERE id = ${id}::uuid AND ("dailyLimit" IS NULL OR CASE WHEN "spentOn" = ${today}::date THEN "spentToday" ELSE 0 END + ${amount} <= "dailyLimit")`;
  return changed > 0;
}

/** For what did not go out after all. Money that was spent on an earlier day changes nothing about today. */
export const uncountSpending = (tx: Tx, { what, id }: Spender, amount: Prisma.Decimal, spentAt: Date) =>
  tx.$executeRaw`
    UPDATE ${TABLES[what]} SET "spentToday" = GREATEST(0, "spentToday" - ${amount}) WHERE id = ${id}::uuid AND "spentOn" = ${dhakaDay(spentAt)}::date`;

/** What counts today. What was spent on an earlier day no longer does. */
export const spentToday = (row: { spentToday: Prisma.Decimal; spentOn: Date | null }) =>
  row.spentOn?.toISOString().slice(0, 10) === dhakaDay() ? row.spentToday.toFixed(2) : "0.00";
