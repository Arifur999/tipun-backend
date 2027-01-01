import type { Prisma, WalletEntryKind } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { prisma, type Tx } from "../../lib/prisma.js";

interface Move {
  businessId: string;
  kind: WalletEntryKind;
  /** Positive adds money, negative takes it */
  amount: Prisma.Decimal;
  /** What it is for, such as "recharge:<id>". A second move with the same reference fails, and everything in the transaction with it. */
  reference: string;
}

/** From here on the owner hears it again when the balance falls below what they chose, see wallet.low.ts. */
export const nowEnough = (tx: Tx, businessId: string) =>
  tx.business.updateMany({
    where: { id: businessId, lowTold: true, lowBalance: { not: null }, balance: { gte: prisma.business.fields.lowBalance } },
    data: { lowTold: false },
  });

/**
 * The only way to change a balance. The check and the change are one database statement,
 * so two campaigns starting at the same moment cannot spend the same taka.
 */
export async function moveMoney(tx: Tx, { businessId, kind, amount, reference }: Move) {
  const [business] = await tx.business.updateManyAndReturn({
    where: { id: businessId, balance: { gte: amount.negated() } },
    data: { balance: { increment: amount } },
    select: { balance: true, lowTold: true },
  });
  if (!business) throw new AppError("NOT_ENOUGH_BALANCE");
  if (business.lowTold && amount.isPositive()) await nowEnough(tx, businessId);
  return tx.walletEntry.create({ data: { businessId, kind, amount, reference, balanceAfter: business.balance } });
}
