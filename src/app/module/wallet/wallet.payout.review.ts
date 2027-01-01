import { Prisma, type Payout } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import { ADMIN_LIMITS } from "../admin/admin.limits.js";
import type { SendPayoutInput } from "../admin/admin.validation.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import type { CameInView, PayoutReviewView } from "./wallet.interface.js";
import { moveMoney } from "./wallet.money.js";
import { payoutView } from "./wallet.payout.js";

const tabs = {
  waiting: { where: { status: "WAITING" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  done: { where: { status: { not: "WAITING" } }, orderBy: [{ settledAt: "desc" }, { id: "desc" }] },
} satisfies Record<string, { where: Prisma.PayoutWhereInput; orderBy: Prisma.PayoutOrderByWithRelationInput[] }>;
export const PAYOUT_TABS = Object.keys(tabs) as [keyof typeof tabs];

export async function whatWaits() {
  const { _count, _max } = await prisma.payout.aggregate({ where: tabs.waiting.where, _count: true, _max: { createdAt: true } });
  return { count: _count, newest: _max.createdAt };
}

/** More payments than this are not worth a look for one payout. */
const MAX_PAYMENTS = 20;

/** The payments the money came in with, the newest first, until they make up the whole amount. It goes back the same way. */
async function cameInWith({ businessId, amount }: Payout): Promise<CameInView[]> {
  const paid = await prisma.recharge.findMany({
    where: { businessId, status: "PAID" },
    orderBy: [{ settledAt: "desc" }, { id: "desc" }],
    take: MAX_PAYMENTS,
  });
  const needed: CameInView[] = [];
  let missing = amount;
  for (const { code, method, supplierRef, settledAt, ...recharge } of paid) {
    if (missing.lessThanOrEqualTo(0)) break;
    const came = recharge.paidAmount ?? recharge.amount;
    needed.push({ code, method, supplierRef, settledAt, amount: came.toFixed(2) });
    missing = missing.minus(came);
  }
  return needed;
}

const OWNER = { where: { role: "OWNER" }, take: 1, select: { user: { select: { name: true, phone: true, oldPhone: true } } } } as const;

async function list(tab: keyof typeof tabs, { take, skip }: Paging) {
  const { where, orderBy } = tabs[tab];
  const [rows, total] = await Promise.all([
    prisma.payout.findMany({ where, orderBy, take, skip, include: { business: { select: { id: true, name: true, members: OWNER } } } }),
    prisma.payout.count({ where }),
  ]);
  const payouts = rows.map(async ({ business: { members, ...business }, ...payout }): Promise<PayoutReviewView> => {
    const owner = members[0]?.user;
    return {
      ...payoutView(payout),
      business,
      phone: owner?.oldPhone ?? owner?.phone ?? "",
      askedByUs: payout.userId === null,
      cameIn: tab === "waiting" ? await cameInWith(payout) : [],
    };
  });
  return { payouts: await Promise.all(payouts), total };
}

const findOne = async (id: string) => {
  const payout = await prisma.payout.findUnique({ where: { id } });
  if (!payout) throw new AppError("NOT_FOUND");
  return payout;
};

/** Writes down that the money was sent. It left the balance when it was asked for, so nothing moves here. */
async function send(id: string, { fee, reference, password }: SendPayoutInput, admin: Me, visitor: Visitor) {
  const { amount, businessId, code } = await findOne(id);
  if (amount.lessThan(fee)) throw new AppError("FEE_TOO_HIGH");
  await countTry(ADMIN_LIMITS.money, admin.id);
  await requirePassword(password, admin, visitor);
  const sent = amount.minus(fee).toFixed(2);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.payout.updateMany({ where: { id, status: "WAITING" }, data: { status: "SENT", fee, reference, settledAt: new Date() } });
    if (count === 0) throw new AppError("ALREADY_DONE");
    await logActivity({ action: "payout.sent", userId: admin.id, businessId, note: `${sent}, ${code}, ${reference}`, visitor }, tx);
  });
  await tellOwner(businessId, "SMS about a payout", (language) => smsText.payoutSent(language, sent));
}

/** It could not be sent. The money is on the balance again, and the customer reads why. */
async function refuse(id: string, reason: string, admin: Me, visitor: Visitor) {
  const { amount, businessId, code } = await findOne(id);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.payout.updateMany({ where: { id, status: "WAITING" }, data: { status: "REFUSED", reason, settledAt: new Date() } });
    if (count === 0) throw new AppError("ALREADY_DONE");
    await moveMoney(tx, { businessId, kind: "PAYOUT", amount, reference: `payout-back:${id}` });
    await logActivity({ action: "payout.refused", userId: admin.id, businessId, note: `${code}: ${reason}`, visitor }, tx);
  });
  await tellOwner(businessId, "SMS about a payout", (language) => smsText.payoutRefused(language, reason));
}

export const PayoutReview = { list, send, refuse };
