import { Prisma, type AreaStatus } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import { ADMIN_LIMITS } from "../admin/admin.limits.js";
import type { AreaFinishInput, AreaOfferInput } from "../admin/admin.validation.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { requireRoom } from "../kyc/kyc.level.js";
import { unspendToday } from "../safety/safety.spend.js";
import { moveMoney } from "../wallet/wallet.money.js";
import { raiseFlag, type Refusal } from "../watch/watch.flag.js";
import type { AreaToDo } from "./area.interface.js";
import { viewOf, withVoice } from "./area.view.js";

const DAY = 86_400_000;
/** So long an offer stands, because suppliers change their prices */
const OFFER_DAYS = 7;

const waitsLongest = [{ updatedAt: "asc" }, { id: "asc" }] satisfies Prisma.AreaOrderOrderByWithRelationInput[];
const newest = [{ updatedAt: "desc" }, { id: "desc" }] satisfies Prisma.AreaOrderOrderByWithRelationInput[];
const tabs = {
  asked: { where: { status: "ASKED" }, orderBy: waitsLongest },
  accepted: { where: { status: "ACCEPTED" }, orderBy: waitsLongest },
  priced: { where: { status: "PRICED" }, orderBy: newest },
  done: { where: { status: { in: ["DONE", "REFUSED", "CANCELLED"] } }, orderBy: newest },
} satisfies Record<string, Prisma.AreaOrderFindManyArgs>;
export const AREA_TABS = Object.keys(tabs) as [keyof typeof tabs];

/** Orders that need something from us */
export const countWaiting = () => prisma.areaOrder.count({ where: { status: { in: ["ASKED", "ACCEPTED"] } } });

const business = { select: { id: true, name: true, kind: true, level: true, createdAt: true, suspendedAt: true } } as const;

async function list(tab: keyof typeof tabs, { take, skip }: Paging): Promise<{ orders: AreaToDo[]; total: number }> {
  const { where, orderBy } = tabs[tab];
  const [rows, total] = await Promise.all([
    prisma.areaOrder.findMany({ where, orderBy, take, skip, include: { ...withVoice, business } }),
    prisma.areaOrder.count({ where }),
  ]);
  return { orders: rows.map((row) => ({ ...viewOf(row), business: row.business, voiceId: row.voiceId, cost: row.cost?.toFixed(2) ?? null })), total };
}

/** Changes an order that is still in one of these states. Two admins at the same moment: only one gets through. */
async function change(tx: Tx, id: string, from: AreaStatus[], data: Prisma.AreaOrderUpdateManyMutationInput) {
  const [order] = await tx.areaOrder.updateManyAndReturn({ where: { id, status: { in: from } }, data });
  if (!order) throw new AppError((await tx.areaOrder.count({ where: { id } })) ? "ALREADY_DONE" : "NOT_FOUND");
  return order;
}

async function tellOwner(businessId: string, write: (language: "bn" | "en") => string) {
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  inBackground("SMS about an order by area", () => sms.send(user.phone, write(user.language)));
}

/** Tells the customer what it would cost. Nothing is charged before they say yes. A second offer takes the place of the first. */
async function offer(id: string, { people, total, cost, note, password }: AreaOfferInput, admin: Me, visitor: Visitor) {
  await countTry(ADMIN_LIMITS.change, admin.id);
  await requirePassword(password, admin, visitor);
  const { businessId } = await prisma.$transaction(async (tx) => {
    const offerUntil = new Date(Date.now() + OFFER_DAYS * DAY);
    const order = await change(tx, id, ["ASKED", "PRICED"], { status: "PRICED", offerPeople: people, offerTotal: total, offerNote: note, offerUntil, cost });
    requireRoom(people, await tx.business.findUniqueOrThrow({ where: { id: order.businessId }, select: { level: true } }));
    await logActivity({ action: "area.priced", userId: admin.id, businessId: order.businessId, note: `৳${Number(total).toFixed(2)}`, visitor }, tx);
    return order;
  });
  await tellOwner(businessId, (language) => smsText.areaPriced(language));
}

/** The money that was set aside and not needed goes back. */
async function payBack(tx: Tx, order: { id: string; businessId: string; acceptedAt: Date | null }, amount: Prisma.Decimal) {
  if (!order.acceptedAt || amount.lte(0)) return;
  await moveMoney(tx, { businessId: order.businessId, kind: "REFUND", amount, reference: `refund:area:${order.id}` });
  await unspendToday(tx, order.businessId, amount, order.acceptedAt);
}

/** We do not do it, also when the supplier lets us down after the customer paid. Then all of the money goes back. */
async function refuse(id: string, { reason, harmful }: Refusal, admin: Me, visitor: Visitor) {
  const { businessId, text, voiceId, userId } = await prisma.$transaction(async (tx) => {
    const order = await change(tx, id, ["ASKED", "PRICED", "ACCEPTED"], { status: "REFUSED", refusedFor: reason, settledAt: new Date() });
    if (order.offerTotal) await payBack(tx, order, order.offerTotal);
    await logActivity({ action: "area.refused", userId: admin.id, businessId: order.businessId, note: reason, visitor }, tx);
    return order;
  });
  if (harmful) {
    const voice = voiceId && (await prisma.voice.findUnique({ where: { id: voiceId }, select: { name: true } }));
    await raiseFlag({ businessId, kind: voice ? "VOICE" : "AREA", rule: "MARKED", text: text ?? (voice ? voice.name : "-"), reason, userId });
  }
  await tellOwner(businessId, (language) => (harmful ? smsText.warned : smsText.areaRefused)(language, reason));
}

/** The supplier is done. The customer pays only for the people it really reached. */
async function finish(id: string, { reached, password }: AreaFinishInput, admin: Me, visitor: Visitor) {
  await countTry(ADMIN_LIMITS.money, admin.id);
  await requirePassword(password, admin, visitor);
  const order = await prisma.$transaction(async (tx) => {
    const { offerPeople, offerTotal, cost, ...accepted } = await change(tx, id, ["ACCEPTED"], { status: "DONE", reached, settledAt: new Date() });
    if (!offerPeople || !offerTotal || reached > offerPeople) throw new AppError("TOO_MANY_REACHED");
    const share = (amount: Prisma.Decimal) => amount.times(reached).dividedBy(offerPeople).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const spent = share(offerTotal);
    await tx.areaOrder.update({ where: { id }, data: { spent, cost: share(cost ?? new Prisma.Decimal(0)) } });
    await payBack(tx, accepted, offerTotal.minus(spent));
    await logActivity({ action: "area.done", userId: admin.id, businessId: accepted.businessId, note: `${reached}/${offerPeople}`, visitor }, tx);
    return accepted;
  });
  await tellOwner(order.businessId, (language) => smsText.areaDone(language, reached));
}

export const AreaReview = { list, offer, refuse, finish };
