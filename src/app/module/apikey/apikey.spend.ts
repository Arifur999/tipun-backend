import type { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { countSpending, uncountSpending } from "../../lib/dailySpend.js";
import type { Tx } from "../../lib/prisma.js";

/** Counts what a key spends today, and refuses more than its limit. */
export async function spend(tx: Tx, keyId: string, amount: Prisma.Decimal) {
  if (!(await countSpending(tx, { what: "key", id: keyId }, amount))) throw new AppError("DAILY_LIMIT");
}

/** For an SMS that did not go out after all */
export const giveBack = (tx: Tx, keyId: string, { price, createdAt }: { price: Prisma.Decimal; createdAt: Date }) =>
  uncountSpending(tx, { what: "key", id: keyId }, price, createdAt);
