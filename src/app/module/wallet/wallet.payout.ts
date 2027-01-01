import { Prisma, type Payout } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { lockBusiness } from "../../lib/lockBusiness.js";
import { smsText } from "../../lib/messages.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import type { Customer, Me, Visitor } from "../auth/auth.interface.js";
import { makeShortCode } from "./wallet.code.js";
import type { PayoutView } from "./wallet.interface.js";
import { WALLET_LIMITS } from "./wallet.limits.js";
import { moveMoney } from "./wallet.money.js";
import type { PayoutInput } from "./wallet.validation.js";

/**
 * How much of the balance can go back: what the customer paid in and did not spend.
 * Money we gave as a present counts as spent first, and is never paid out.
 */
export async function refundable(businessId: string, db: Tx = prisma) {
  const { balance } = await db.business.findUniqueOrThrow({ where: { id: businessId }, select: { balance: true } });
  // A payout is a line below zero, so this is what came in and is not back with the customer yet
  const { _sum } = await db.walletEntry.aggregate({ where: { businessId, kind: { in: ["RECHARGE", "PAYOUT"] } }, _sum: { amount: true } });
  return Prisma.Decimal.max(0, Prisma.Decimal.min(balance, _sum.amount ?? 0));
}

/** Closed accounts with money that can go back, because a payment came after they closed. Nobody would ever look there. */
export async function closedWithMoney() {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT businesses.id FROM businesses JOIN wallet_entries ON wallet_entries."businessId" = businesses.id AND wallet_entries.kind IN ('RECHARGE', 'PAYOUT')
    WHERE businesses."closedAt" IS NOT NULL AND businesses.balance > 0 GROUP BY businesses.id HAVING SUM(wallet_entries.amount) > 0`;
  return rows.map(({ id }) => id);
}

export const payoutView = ({ id, code, amount, status, fee, reference, reason, createdAt, settledAt }: Payout): PayoutView => ({
  ...{ id, code, status, reference, reason, createdAt, settledAt },
  amount: amount.toFixed(2),
  fee: fee?.toFixed(2) ?? null,
});

interface Asked {
  businessId: string;
  amount: string;
  /** Who pressed the button: the customer, or a Super Admin for them */
  by: Me;
  visitor: Visitor;
}

/** Takes the money off the balance, so it cannot be spent while it waits to be sent back. One at a time, so nobody sends the same money twice. */
export async function takeOut({ businessId, amount, by, visitor }: Asked) {
  await prisma.$transaction(async (tx) => {
    await lockBusiness(tx, businessId);
    if ((await tx.payout.count({ where: { businessId, status: "WAITING" } })) > 0) throw new AppError("PAYOUT_WAITING");
    if ((await refundable(businessId, tx)).lessThan(amount)) throw new AppError("PAYOUT_TOO_HIGH");
    const userId = by.role === "CUSTOMER" ? by.id : null;
    const payout = await tx.payout.create({ data: { code: makeShortCode(), businessId, userId, amount } });
    await moveMoney(tx, { businessId, kind: "PAYOUT", amount: payout.amount.negated(), reference: `payout:${payout.id}` });
    await logActivity({ action: "payout.asked", userId: by.id, businessId, note: `${payout.amount.toFixed(2)}, ${payout.code}`, visitor }, tx);
  });
  await tellOwner(businessId, "SMS about a payout", (language) => smsText.payoutAsked(language, new Prisma.Decimal(amount).toFixed(2)));
}

/** A customer wants money back. Where it goes is not asked: it goes back the way it came, so a stolen login cannot send it anywhere else. */
async function ask({ amount, password }: PayoutInput, me: Customer, visitor: Visitor) {
  await countTry(WALLET_LIMITS.payout, me.business.id);
  await requirePassword(password, me, visitor);
  await takeOut({ businessId: me.business.id, amount, by: me, visitor });
}

async function list(me: Customer, { take, skip }: Paging) {
  const where = { businessId: me.business.id };
  const [rows, total] = await Promise.all([
    prisma.payout.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.payout.count({ where }),
  ]);
  return { payouts: rows.map(payoutView), total };
}

export const PayoutService = { ask, list };
