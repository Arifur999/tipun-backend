import { Prisma, type Recharge } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import type { RechargeReviewView } from "./wallet.interface.js";
import { WALLET_LIMITS } from "./wallet.limits.js";
import { moveMoney } from "./wallet.money.js";
import { viewOf } from "./wallet.recharge.js";
import { bankRef } from "./wallet.validation.js";

/** What no payment company can decide for us: bank transfers, and payments of another amount than the recharge. */
const FOR_US = { OR: [{ method: "BANK" }, { paidAmount: { not: null } }] } satisfies Prisma.RechargeWhereInput;

const tabs = {
  waiting: { where: { ...FOR_US, status: "PENDING" }, orderBy: { createdAt: "asc" } },
  done: { where: { ...FOR_US, status: { not: "PENDING" } }, orderBy: { settledAt: "desc" } },
} satisfies Record<string, { where: Prisma.RechargeWhereInput; orderBy: Prisma.RechargeOrderByWithRelationInput }>;
export const RECHARGE_TABS = Object.keys(tabs) as [keyof typeof tabs];

async function list(tab: keyof typeof tabs, { take, skip }: Paging) {
  const { where, orderBy } = tabs[tab];
  const [rows, total] = await Promise.all([
    prisma.recharge.findMany({ where, orderBy, take, skip, include: { business: { select: { id: true, name: true } } } }),
    prisma.recharge.count({ where }),
  ]);
  return { recharges: rows.map((row): RechargeReviewView => ({ ...viewOf(row), business: row.business, supplierRef: row.supplierRef })), total };
}

const countWaiting = () => prisma.recharge.count({ where: tabs.waiting.where });

interface Acceptance {
  /** What the bank statement says. Null for a payment company, which says it itself. */
  bank: { amount: string; reference: string } | null;
  password: string;
}

/** For the bank a person says how much came. For the others only the payment company does, and nobody can make up a number. */
function paymentOf({ method, paidAmount, supplierRef }: Recharge, bank: Acceptance["bank"]) {
  if (method !== "BANK") return paidAmount && { amount: paidAmount, supplierRef };
  return bank && { amount: new Prisma.Decimal(bank.amount), supplierRef: `bank:${bankRef(bank.reference)}` };
}

const isTaken = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** Adds what really arrived to the balance. Only the first one to press it does, and one bank payment counts for one recharge. */
async function accept(id: string, { bank, password }: Acceptance, admin: Me, visitor: Visitor) {
  const recharge = await prisma.recharge.findUnique({ where: { id } });
  if (!recharge) throw new AppError("NOT_FOUND");
  const payment = paymentOf(recharge, bank);
  if (!payment) throw new AppError("VALIDATION_FAILED");
  await countTry(WALLET_LIMITS.accept, admin.id);
  await requirePassword(password, admin, visitor);
  const { amount, supplierRef } = payment;
  const { businessId, code } = recharge;
  await prisma
    .$transaction(async (tx) => {
      const { count } = await tx.recharge.updateMany({
        where: { id, status: "PENDING", ...FOR_US },
        data: { status: "PAID", settledAt: new Date(), supplierRef, paidAmount: amount.equals(recharge.amount) ? null : amount },
      });
      if (count === 0) throw new AppError("ALREADY_DONE");
      await moveMoney(tx, { businessId, kind: "RECHARGE", amount, reference: `recharge:${id}` });
      await logActivity(
        { action: "recharge.accepted", userId: admin.id, businessId, note: `${amount.toFixed(2)}, ${code}, ${supplierRef ?? "-"}`, visitor },
        tx,
      );
    })
    .catch((error: unknown) => {
      throw isTaken(error) ? new AppError("PAYMENT_USED") : error;
    });
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  inBackground("SMS about a recharge", () => sms.send(user.phone, smsText.recharged(user.language, amount.toFixed(2))));
}

/** The money never came, or was sent back. */
async function close(id: string, reason: string, admin: Me, visitor: Visitor) {
  await prisma.$transaction(async (tx) => {
    const [closed] = await tx.recharge.updateManyAndReturn({
      where: { id, status: "PENDING", ...FOR_US },
      data: { status: "CANCELLED", settledAt: new Date() },
    });
    if (!closed) throw new AppError("ALREADY_DONE");
    await logActivity({ action: "recharge.closed", userId: admin.id, businessId: closed.businessId, note: `${closed.code}: ${reason}`, visitor }, tx);
  });
}

export const RechargeReview = { list, countWaiting, accept, close };
