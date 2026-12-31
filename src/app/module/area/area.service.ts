import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { checkDailyArea, requireRoom, requireVerified } from "../kyc/kyc.level.js";
import { spendToday } from "../safety/safety.spend.js";
import { moveMoney } from "../wallet/wallet.money.js";
import { forbidHarm, forbidScam } from "../watch/watch.flag.js";
import type { AreaView } from "./area.interface.js";
import { AREA_LIMITS } from "./area.limits.js";
import type { AcceptInput, AskInput } from "./area.validation.js";
import { viewOf, withVoice } from "./area.view.js";

async function list(me: Customer, { take, skip }: Paging): Promise<{ orders: AreaView[]; total: number }> {
  const where = { businessId: me.business.id };
  const [rows, total] = await Promise.all([
    prisma.areaOrder.findMany({ where, include: withVoice, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.areaOrder.count({ where }),
  ]);
  return { orders: rows.map(viewOf), total };
}

/** A recording we have listened to. It cannot be deleted while someone needs it. */
async function requireVoice(tx: Tx, voiceId: string | null, businessId: string) {
  const [voice] = await tx.$queryRaw<{ status: string }[]>`
    SELECT status FROM voices WHERE id = ${voiceId}::uuid AND "businessId" = ${businessId}::uuid FOR SHARE`;
  if (voice?.status !== "APPROVED") throw new AppError("VOICE_NOT_READY");
}

/** Asks us for a price. Costs nothing yet. */
async function ask(input: AskInput, me: Customer, visitor: Visitor): Promise<AreaView> {
  const businessId = me.business.id;
  requireVerified(me.business);
  requireRoom(input.people, me.business);
  const written = [input.channel === "SMS" ? input.text : null, input.places, input.note].filter((text) => text !== null);
  const who = { businessId, kind: "AREA" as const, userId: me.id };
  await forbidHarm(written, who);
  await forbidScam(written, who);
  await countTry(AREA_LIMITS.ask, businessId);
  return prisma.$transaction(async (tx) => {
    if (input.channel === "CALL") await requireVoice(tx, input.voiceId, businessId);
    const order = await tx.areaOrder.create({ data: { ...input, businessId, userId: me.id }, include: withVoice });
    await logActivity({ action: "area.asked", userId: me.id, businessId, note: order.district, visitor }, tx);
    return viewOf(order);
  });
}

/** Says yes to exactly the offer on the screen. The money is set aside now, and what is not used comes back at the end. */
async function accept(id: string, { people, total }: AcceptInput, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  requireVerified(me.business);
  await countTry(AREA_LIMITS.accept, businessId);
  await prisma.$transaction(async (tx) => {
    const [order] = await tx.areaOrder.updateManyAndReturn({
      where: { id, businessId, status: "PRICED", offerPeople: people, offerTotal: total, offerUntil: { gt: new Date() } },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
    if (!order?.offerTotal) throw new AppError((await tx.areaOrder.count({ where: { id, businessId } })) ? "OFFER_CHANGED" : "NOT_FOUND");
    if (order.channel === "CALL") await requireVoice(tx, order.voiceId, businessId);
    await logActivity({ action: "area.accepted", userId: me.id, businessId, note: `৳${total}`, visitor }, tx);
    await moveMoney(tx, { businessId, kind: "AREA", amount: order.offerTotal.negated(), reference: `area:${id}` });
    await spendToday(tx, businessId, order.offerTotal);
    await checkDailyArea(tx, businessId);
  });
}

/** Only before the customer said yes. After that the supplier is on it. */
async function cancel(id: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.areaOrder.updateMany({ where: { id, businessId, status: { in: ["ASKED", "PRICED"] } }, data: { status: "CANCELLED" } });
    if (count === 0) throw new AppError((await tx.areaOrder.count({ where: { id, businessId } })) ? "ALREADY_DONE" : "NOT_FOUND");
    await logActivity({ action: "area.cancelled", userId: me.id, businessId, visitor }, tx);
  });
}

export const AreaService = { list, ask, accept, cancel };
