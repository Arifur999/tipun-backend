import type { Campaign, Prisma, VoiceStatus } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { callsAreOn } from "../../lib/call.js";
import { sendingDay } from "../../lib/daytime.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Customer, Me, Visitor } from "../auth/auth.interface.js";
import { requireVerified } from "../kyc/kyc.level.js";
import { payForCalls } from "../call/call.send.js";
import { payFor, totalOf } from "../sms/sms.send.js";
import { unspendToday } from "../safety/safety.spend.js";
import { requireSend } from "../team/team.rights.js";
import { takeFee } from "../wallet/wallet.fee.js";
import { moveMoney } from "../wallet/wallet.money.js";
import { checkSender, findMine, forbidWrong, requireAhead, writeAll } from "./campaign.draft.js";
import { CAMPAIGN_LIMITS } from "./campaign.limits.js";
import { doubtsAbout, isFarMore } from "./campaign.rules.js";
import type { StartInput } from "./campaign.validation.js";

/** A campaign that calls needs a recording we have listened to. It cannot be deleted while the campaign starts. */
async function requireVoice(tx: Tx, { voiceId }: Campaign) {
  if (!callsAreOn) throw new AppError("CALLS_OFF");
  const [voice] = await tx.$queryRaw<{ status: VoiceStatus }[]>`SELECT status FROM voices WHERE id = ${voiceId}::uuid FOR SHARE`;
  if (voice?.status !== "APPROVED") throw new AppError("VOICE_NOT_READY");
}

/** Nobody of these gets anything any more. */
export async function dropWaiting(tx: Tx, campaignId: string) {
  const waiting = { where: { campaignId, status: "QUEUED" as const }, data: { status: "CANCELLED" as const } };
  await tx.sms.updateMany(waiting);
  await tx.call.updateMany(waiting);
}

/**
 * Starts a draft: writes every SMS and every call down and takes the most it can cost from the balance, all or nothing.
 * Pressing start twice starts it once, because only a draft can start. One that looks like spam waits until a Super Admin has read it.
 */
async function start(id: string, { maxCost, fee, savedAt }: StartInput, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  const draft = await findMine(id, me);
  if (draft.status !== "DRAFT") return;
  // Someone else in the team wrote something else since
  if (savedAt && savedAt.getTime() !== draft.updatedAt.getTime()) throw new AppError("PRICE_CHANGED");
  requireVerified(me.business);
  checkSender(draft, me);
  requireAhead(draft.startAt);
  await countTry(CAMPAIGN_LIMITS.start, businessId);
  const { messages, call, smsTotal, callTotal, total } = await writeAll(draft);
  if (messages.length === 0) throw new AppError("NOBODY_LEFT");
  // The list, the names or the price changed since the customer saw the cost
  if (total.plus(fee).greaterThan(maxCost)) throw new AppError("PRICE_CHANGED");

  await forbidWrong(
    messages.map(({ text }) => text),
    me,
  );
  const { doubts, examples } = await doubtsAbout(businessId, messages);
  const review = { status: "REVIEW" as const, examples };
  const now = new Date();
  const startAt = draft.startAt && draft.startAt > now ? draft.startAt : now;
  await prisma.$transaction(
    async (tx) => {
      const { count } = await tx.campaign.updateMany({
        // Someone may have changed the draft while we wrote the messages
        where: { id, status: "DRAFT", updatedAt: draft.updatedAt },
        data: { ...(doubts.length > 0 ? review : { status: "ACTIVE" }), doubts, startAt, people: messages.length, held: total },
      });
      if (count === 0) {
        if (await tx.campaign.count({ where: { id, status: "DRAFT" } })) throw new AppError("PRICE_CHANGED");
        return;
      }
      const written = await tx.sms.createManyAndReturn({
        data: messages.map((message) => ({ ...message, businessId, campaignId: id })),
        select: { id: true, phone: true },
      });
      if (call) {
        await requireVoice(tx, draft);
        const { voiceId } = draft;
        await tx.call.createMany({ data: written.map((sms) => ({ ...call, businessId, campaignId: id, smsId: sms.id, phone: sms.phone, voiceId })) });
      }
      await logActivity({ action: "campaign.started", userId: me.id, businessId, visitor }, tx);
      // Last, so the balance is locked for as short as possible
      if ((await takeFee(tx, businessId)).greaterThan(fee)) throw new AppError("PRICE_CHANGED");
      await payFor(tx, { businessId, price: smsTotal, reference: `campaign:${id}`, plannedFor: sendingDay(startAt) });
      if (call) await payForCalls(tx, businessId, callTotal, `campaign-calls:${id}`);
      if (await isFarMore(tx, businessId)) await tx.campaign.update({ where: { id }, data: { ...review, doubts: [...doubts, "MANY"] } });
    },
    { timeout: 30_000 },
  );
}

/** Pauses a campaign or lets it go on. What the supplier already has still goes out. */
async function move(id: string, to: "PAUSED" | "ACTIVE", me: Customer) {
  const from = to === "PAUSED" ? "ACTIVE" : "PAUSED";
  if (to === "ACTIVE") requireSend(me);
  await findMine(id, me);
  await prisma.campaign.updateMany({ where: { id, status: from, settledAt: null }, data: { status: to } });
}

const canStop = { status: { in: ["REVIEW", "ACTIVE", "PAUSED"] }, settledAt: null } satisfies Prisma.CampaignWhereInput;

async function stopForGood(id: string, businessId: string, by: Me, visitor: Visitor) {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.campaign.updateMany({ where: { id, ...canStop }, data: { status: "CANCELLED" } });
    if (count === 0) return;
    await dropWaiting(tx, id);
    await logActivity({ action: "campaign.cancelled", userId: by.id, businessId, visitor }, tx);
  });
  await settle(id);
}

/** Stops a campaign for good. The money for everything that did not go out comes back. */
async function cancel(id: string, me: Customer, visitor: Visitor) {
  await findMine(id, me);
  await stopForGood(id, me.business.id, me, visitor);
}

/** The same for everything a customer has going. For a Super Admin: someone who is banned cannot do it, and their money waits in it. */
async function cancelAll(businessId: string, admin: Me, visitor: Visitor) {
  const campaigns = await prisma.campaign.findMany({ where: { businessId, ...canStop }, select: { id: true } });
  if (campaigns.length === 0) throw new AppError("ALREADY_DONE");
  for (const { id } of campaigns) await stopForGood(id, businessId, admin, visitor);
}

const unsettled = {
  settledAt: null,
  status: { in: ["ACTIVE", "PAUSED", "CANCELLED"] },
  messages: { none: { status: { in: ["QUEUED", "SENDING"] } } },
  calls: { none: { status: { in: ["QUEUED", "CALLING"] } } },
} satisfies Prisma.CampaignWhereInput;

/** Closes a campaign with nobody left to write to or call and gives back what it did not use. Only the first caller can. */
async function settle(id: string) {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.campaign.updateMany({ where: { id, ...unsettled }, data: { settledAt: new Date() } });
    if (count === 0) return;
    const sms = await tx.sms.aggregate({ where: { campaignId: id, status: "SENT" }, _sum: { price: true } });
    const calls = await tx.call.aggregate({ where: { campaignId: id, status: "ANSWERED" }, _sum: { price: true } });
    const spent = totalOf([sms, calls].flatMap(({ _sum }) => _sum.price ?? []));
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
  const late = { where: { status: "QUEUED" as const, campaign: { status: "CANCELLED" as const, settledAt: null } }, data: { status: "CANCELLED" as const } };
  await prisma.sms.updateMany(late);
  await prisma.call.updateMany(late);
  const done = await prisma.campaign.findMany({ where: unsettled, select: { id: true }, take: 100 });
  for (const { id } of done) await settle(id);
}

export const RunService = { start, move, cancel, cancelAll, settle, settleAll };
