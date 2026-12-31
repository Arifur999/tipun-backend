import { CallStatus, Prisma, SmsReply, SmsStatus, type Campaign } from "../../../generated/prisma/client.js";
import { isDaytime, nextDaytime } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer } from "../auth/auth.interface.js";
import { roomToday } from "../kyc/kyc.level.js";
import { findQuiet } from "../safety/safety.quiet.js";
import { hasLink } from "../sms/sms.text.js";
import { findMine } from "./campaign.draft.js";
import type { CampaignDetail, CampaignSmsView, CampaignState, CampaignView } from "./campaign.interface.js";

const stateOf = ({ status, startAt }: Campaign): CampaignState => {
  if (status !== "ACTIVE") return status;
  return startAt && startAt > new Date() ? "NEXT" : "LIVE";
};

const viewOf = (campaign: Campaign): CampaignView => ({
  id: campaign.id,
  name: campaign.name,
  state: stateOf(campaign),
  startAt: campaign.startAt,
  people: campaign.people,
  held: campaign.held.toFixed(2),
  spent: campaign.spent?.toFixed(2) ?? null,
  createdAt: campaign.createdAt,
});

/** The tabs above the list */
const tabs = {
  all: () => ({}),
  live: () => ({ OR: [{ status: "ACTIVE" as const, startAt: { lte: new Date() } }, { status: { in: ["PAUSED" as const, "REVIEW" as const] } }] }),
  next: () => ({ status: "ACTIVE" as const, startAt: { gt: new Date() } }),
  done: () => ({ status: { in: ["FINISHED" as const, "CANCELLED" as const] } }),
  draft: () => ({ status: "DRAFT" as const }),
} satisfies Record<string, () => Prisma.CampaignWhereInput>;
export const CAMPAIGN_TABS = Object.keys(tabs) as [keyof typeof tabs];

async function all(tab: keyof typeof tabs, me: Customer, { take, skip }: Paging) {
  const where = { businessId: me.business.id, ...tabs[tab]() };
  const [rows, total] = await Promise.all([
    prisma.campaign.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.campaign.count({ where }),
  ]);
  return { campaigns: rows.map(viewOf), total };
}

/** An SMS that will not reach anybody any more */
const UNSENT: SmsStatus[] = ["REFUSED", "STOPPED", "CANCELLED"];

const zeros = <T extends string>(names: T[]) => Object.fromEntries(names.map((name) => [name, 0])) as Record<T, number>;

/** Why a running campaign does not move: it is night, or this customer sent all they may today. */
async function waitsFor({ id, businessId }: Campaign) {
  if (!isDaytime(new Date())) return "MORNING";
  const [room, next] = await Promise.all([
    roomToday(businessId),
    prisma.sms.findFirst({ where: { campaignId: id, status: "QUEUED" }, orderBy: { id: "asc" }, select: { parts: true } }),
  ]);
  return next && room !== null && next.parts > room ? "TOMORROW" : null;
}

/** When the phone of the next person rings: not at night, and not while the campaign stands still. */
async function nextCallOf({ status, businessId }: Campaign, plannedFor: Date | null) {
  if (status !== "ACTIVE" || !plannedFor) return null;
  const isQuiet = await findQuiet([businessId]);
  if (isQuiet(businessId)) return null;
  return nextDaytime(new Date(Math.max(plannedFor.getTime(), Date.now())));
}

/** The calls of a campaign to people who did not answer its SMS */
async function callsOf(campaign: Campaign) {
  const { id, voiceId, callAfter } = campaign;
  const calls = zeros(Object.values(CallStatus));
  if (!callAfter) return { call: null, nextCallAt: null, calls, spentOnCalls: 0 };
  const [groups, voice, next] = await Promise.all([
    prisma.call.groupBy({ by: ["status"], where: { campaignId: id }, _count: true, _sum: { price: true } }),
    voiceId ? prisma.voice.findUnique({ where: { id: voiceId }, select: { name: true } }) : null,
    prisma.call.aggregate({ where: { campaignId: id, status: "QUEUED" }, _min: { callAt: true } }),
  ]);
  for (const { status, _count } of groups) calls[status] = _count;
  const spentOnCalls = groups.find(({ status }) => status === "ANSWERED")?._sum.price ?? 0;
  return { call: { voiceId, name: voice?.name ?? null, after: callAfter }, nextCallAt: await nextCallOf(campaign, next._min.callAt), calls, spentOnCalls };
}

/** One campaign with what came of it so far. */
async function get(id: string, me: Customer): Promise<CampaignDetail> {
  const campaign = await findMine(id, me);
  const groups = await prisma.sms.groupBy({ by: ["status", "reply"], where: { campaignId: id }, _count: true, _sum: { price: true } });
  const counts = zeros(Object.values(SmsStatus));
  const replies = zeros(Object.values(SmsReply));
  let spentSoFar = new Prisma.Decimal(0);
  let noReply = 0;
  let unsent = 0;
  for (const { status, reply, _count, _sum } of groups) {
    counts[status] += _count;
    if (reply) replies[reply] += _count;
    else if (status === "SENT") noReply += _count;
    else if (UNSENT.includes(status)) unsent += _count;
    if (status === "SENT") spentSoFar = spentSoFar.plus(_sum.price ?? 0);
  }
  const { calls, spentOnCalls, ...calling } = await callsOf(campaign);
  return {
    ...viewOf(campaign),
    ...calling,
    calls,
    listId: campaign.listId,
    text: campaign.text,
    sender: campaign.sender,
    hasLink: hasLink(campaign.text),
    refusedFor: campaign.refusedFor,
    settledAt: campaign.settledAt,
    waitsFor: stateOf(campaign) === "LIVE" ? await waitsFor(campaign) : null,
    spentSoFar: spentSoFar.plus(spentOnCalls).toFixed(2),
    counts,
    replies,
    noReply,
    unsent,
  };
}

/** The tabs above the people */
const results = {
  all: {},
  confirmed: { reply: "CONFIRMED" },
  cancelled: { reply: "CANCELLED" },
  callme: { reply: "CALL_ME" },
  none: { status: "SENT", reply: null },
  // Someone the SMS did not reach may have answered the call
  unsent: { status: { in: UNSENT }, reply: null },
} satisfies Record<string, Prisma.SmsWhereInput>;
export const RESULT_TABS = Object.keys(results) as [keyof typeof results];

const shown = {
  ...{ id: true, name: true, phone: true, status: true, reply: true, sentAt: true, repliedAt: true },
  call: { select: { status: true, pressed: true } },
} as const;

async function people(id: string, tab: keyof typeof results, me: Customer, { take, skip }: Paging) {
  await findMine(id, me);
  const where = { campaignId: id, ...results[tab] };
  const [rows, total] = await Promise.all([
    prisma.sms.findMany({ where, select: shown, orderBy: { id: "asc" }, take, skip }) satisfies Promise<CampaignSmsView[]>,
    prisma.sms.count({ where }),
  ]);
  return { people: rows, total };
}

/** Everyone at once, for the Excel file. */
async function everyone(id: string, me: Customer): Promise<CampaignSmsView[]> {
  await findMine(id, me);
  return prisma.sms.findMany({ where: { campaignId: id }, select: shown, orderBy: { id: "asc" } });
}

export const ReportService = { all, get, people, everyone };
