import type { Prisma, WalletEntryKind } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import type { Tx } from "../../lib/prisma.js";

interface Move {
  businessId: string;
  kind: WalletEntryKind;
  /** Positive adds money, negative takes it */
  amount: Prisma.Decimal;
  /** What it is for, such as "recharge:<id>". A second move with the same reference fails, and everything in the transaction with it. */
  reference: string;
}

/**
 * The only way to change a balance. The check and the change are one database statement,
 * so two campaigns starting at the same moment cannot spend the same taka.
 */
export async function moveMoney(tx: Tx, { businessId, kind, amount, reference }: Move) {
  const [business] = await tx.business.updateManyAndReturn({
    where: { id: businessId, balance: { gte: amount.negated() } },
    data: { balance: { increment: amount } },
    select: { balance: true },
  });
  if (!business) throw new AppError("NOT_ENOUGH_BALANCE");
  return tx.walletEntry.create({ data: { businessId, kind, amount, reference, balanceAfter: business.balance } });
}
