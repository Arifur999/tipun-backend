import type { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { countSpending, uncountSpending } from "../../lib/dailySpend.js";
import { readPlatform } from "../../lib/platform.js";
import type { Tx } from "../../lib/prisma.js";

/** Refuses to spend while the customer or a Super Admin has stopped all sending, or more than the limit the customer set for one day. */
export async function spendToday(tx: Tx, businessId: string, amount: Prisma.Decimal) {
  const { stoppedAt, suspendedAt, heldAt } = await tx.business.findUniqueOrThrow({
    where: { id: businessId },
    select: { stoppedAt: true, suspendedAt: true, heldAt: true },
  });
  if (suspendedAt) throw new AppError("ACCOUNT_SUSPENDED");
  if ((await readPlatform(tx)).stoppedAt) throw new AppError("SENDING_PAUSED");
  if (heldAt) throw new AppError("SENDING_HELD");
  if (stoppedAt) throw new AppError("SENDING_STOPPED");
  if (!(await countSpending(tx, { what: "business", id: businessId }, amount))) throw new AppError("SPEND_LIMIT");
}

/** Money that came back leaves room for something else, when it was spent today. */
export const unspendToday = (tx: Tx, businessId: string, amount: Prisma.Decimal, spentAt: Date) =>
  uncountSpending(tx, { what: "business", id: businessId }, amount, spentAt);
