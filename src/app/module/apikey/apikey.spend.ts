import type { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { dhakaDay } from "../../lib/daytime.js";
import type { Tx } from "../../lib/prisma.js";

/**
 * Counts what a key spends on one day in Bangladesh. The check and the change are one database statement,
 * so many requests at the same moment cannot go over the limit together.
 */
export async function spend(tx: Tx, keyId: string, amount: Prisma.Decimal) {
  const today = dhakaDay();
  const changed = await tx.$executeRaw`
    UPDATE api_keys SET "spentToday" = CASE WHEN "spentOn" = ${today}::date THEN "spentToday" ELSE 0 END + ${amount}, "spentOn" = ${today}::date
    WHERE id = ${keyId}::uuid AND ("dailyLimit" IS NULL OR CASE WHEN "spentOn" = ${today}::date THEN "spentToday" ELSE 0 END + ${amount} <= "dailyLimit")`;
  if (changed === 0) throw new AppError("DAILY_LIMIT");
}

/** For an SMS that did not go out after all. One from yesterday changes nothing about today. */
export const giveBack = (tx: Tx, keyId: string, { price, createdAt }: { price: Prisma.Decimal; createdAt: Date }) =>
  tx.$executeRaw`
    UPDATE api_keys SET "spentToday" = GREATEST(0, "spentToday" - ${price}) WHERE id = ${keyId}::uuid AND "spentOn" = ${dhakaDay(createdAt)}::date`;
