import { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { sendingDay } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { requireVerified } from "../kyc/kyc.level.js";
import { payFor } from "../sms/sms.send.js";
import { unspendToday } from "../safety/safety.spend.js";
import { moveMoney } from "../wallet/wallet.money.js";
import { findMine, writeAll } from "./campaign.draft.js";
import { CAMPAIGN_LIMITS } from "./campaign.limits.js";
import { doubtsAbout } from "./campaign.rules.js";

/**
 * Starts a draft: writes every SMS down and takes the most it can cost from the balance, all or nothing.
 * Pressing start twice starts it once, because only a draft can start. One that looks like spam waits until a Super Admin has read it.
 */
async function start(id: string, maxCost: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  const draft = await findMine(id, me);
  if (draft.status !== "DRAFT") return;
  requireVerified(me.business);
  await countTry(CAMPAIGN_LIMITS.start, businessId);
  const { messages, total } = await writeAll(draft);
  if (messages.length === 0) throw new AppError("NOBODY_LEFT");
  // The list, the names or the price changed since the customer saw the cost
  if (total.greaterThan(maxCost)) throw new AppError("PRICE_CHANGED");

  const doubts = await doubtsAbout(businessId, messages);
  const now = new Date();
  const startAt = draft.startAt && draft.startAt > now ? draft.startAt : now;
  await prisma.$transaction(
    async (tx) => {
      const { count } = await tx.campaign.updateMany({
        // Someone may have changed the draft while we wrote the messages
        where: { id, status: "DRAFT", updatedAt: draft.updatedAt },
        data: { status: doubts.length > 0 ? "REVIEW" : "ACTIVE", doubts, startAt, people: messages.length, held: total },
      });
      if (count === 0) throw new AppError("PRICE_CHANGED");
      await tx.sms.createMany({ data: messages.map((message) => ({ ...message, businessId, campaignId: id })) });
      await logActivity({ action: "campaign.started", userId: me.id, businessId, visitor }, tx);
      // Last, so the balance is locked for as short as possible
      await payFor(tx, { businessId, price: total, reference: `campaign:${id}`, plannedFor: sendingDay(startAt) });
    },
    { timeout: 30_000 },
  );
}

/** Pauses a campaign or lets it go on. What the supplier already has still goes out. */
async function move(id: string, to: "PAUSED" | "ACTIVE", me: Customer) {
  const from = to === "PAUSED" ? "ACTIVE" : "PAUSED";
  await findMine(id, me);
  await prisma.campaign.updateMany({ where: { id, status: from, settledAt: null }, data: { status: to } });
}

/** Stops a campaign for good. The money for everything that did not go out comes back. */
async function cancel(id: string, me: Customer, visitor: Visitor) {
  await findMine(id, me);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.campaign.updateMany({
      where: { id, status: { in: ["REVIEW", "ACTIVE", "PAUSED"] }, settledAt: null },
      data: { status: "CANCELLED" },
    });
    if (count === 0) return;
    await tx.sms.updateMany({ where: { campaignId: id, status: "QUEUED" }, data: { status: "CANCELLED" } });
    await logActivity({ action: "campaign.cancelled", userId: me.id, businessId: me.business.id, visitor }, tx);
  });
  await settle(id);
}

const nothingLeft = { none: { status: { in: ["QUEUED", "SENDING"] } } } satisfies Prisma.SmsListRelationFilter;
const unsettled = { settledAt: null, status: { in: ["ACTIVE", "PAUSED", "CANCELLED"] }, messages: nothingLeft } satisfies Prisma.CampaignWhereInput;

/** Closes a campaign with nothing left to send and gives back what it did not use. Only the first caller can. */
async function settle(id: string) {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.campaign.updateMany({ where: { id, ...unsettled }, data: { settledAt: new Date() } });
    if (count === 0) return;
    const { _sum } = await tx.sms.aggregate({ where: { campaignId: id, status: "SENT" }, _sum: { price: true } });
    const spent = _sum.price ?? new Prisma.Decimal(0);
    const { businessId, held, status } = await tx.campaign.findUniqueOrThrow({ where: { id } });
    await tx.campaign.update({ where: { id }, data: { spent, status: status === "CANCELLED" ? "CANCELLED" : "FINISHED" } });
    const rest = held.minus(spent);
    if (rest.lessThanOrEqualTo(0)) return;
    const paid = await tx.walletEntry.findUniqueOrThrow({ where: { reference: `campaign:${id}` }, select: { createdAt: true } });
    await moveMoney(tx, { businessId, kind: "REFUND", amount: rest, reference: `refund:campaign:${id}` });
    await unspendToday(tx, businessId, rest, paid.createdAt);
  });
}

async function settleAll() {
  // The supplier was busy with these at the moment their campaign was cancelled, so they went back into the queue
  await prisma.sms.updateMany({ where: { status: "QUEUED", campaign: { status: "CANCELLED", settledAt: null } }, data: { status: "CANCELLED" } });
  const done = await prisma.campaign.findMany({ where: unsettled, select: { id: true }, take: 100 });
  for (const { id } of done) await settle(id);
}

export const RunService = { start, move, cancel, settle, settleAll };
