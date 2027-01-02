import { Prisma } from "../../../generated/prisma/client.js";
import { startOfDhakaDay } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { soldPerDay } from "../../lib/sales.js";
import type { Customer } from "../auth/auth.interface.js";
import type { OverviewDay, OverviewView } from "./overview.interface.js";
import { latestOf } from "./overview.latest.js";

const DAY = 86_400_000;
const LATEST = 5;
const CAMPAIGNS = 3;

/** What they sent and what it cost. The monthly fee is not about a day, so only the list of their balance shows it. */
async function daysOf(businessId: string): Promise<OverviewDay[]> {
  const days = await soldPerDay(Prisma.sql`WHERE "businessId" = ${businessId}::uuid AND sms + calls > 0`);
  return days.map(({ time, sms, calls, sales }) => ({ day: time, sms, calls, spent: sales.toFixed(2) }));
}

/** What went wrong today, and what people answered today */
async function todayOf(businessId: string): Promise<OverviewView["today"]> {
  const today = { gte: startOfDhakaDay() };
  const [unsent, missed, replies] = await Promise.all([
    prisma.sms.aggregate({ where: { businessId, isTest: false, status: "REFUSED", claimedAt: today }, _sum: { parts: true } }),
    prisma.call.count({ where: { businessId, isTest: false, status: "MISSED", claimedAt: today } }),
    prisma.sms.groupBy({ by: ["reply"], where: { businessId, repliedAt: today }, _count: true }),
  ]);
  const said = (reply: string) => replies.find((row) => row.reply === reply)?._count ?? 0;
  return { unsent: unsent._sum.parts ?? 0, missed, confirmed: said("CONFIRMED"), cancelled: said("CANCELLED"), callMe: said("CALL_ME") };
}

/** Since yesterday, because an order that was cancelled in the evening is packed the next morning. */
async function answersOf(businessId: string): Promise<OverviewView["answers"]> {
  const since = startOfDhakaDay(new Date(Date.now() - DAY));
  const rows = await prisma.sms.groupBy({
    by: ["campaignId", "reply"],
    where: { businessId, repliedAt: { gte: since }, reply: { in: ["CANCELLED", "CALL_ME"] }, campaignId: { not: null } },
    _count: true,
  });
  const ids = rows.map(({ campaignId }) => campaignId).filter((id) => id !== null);
  const campaigns = await prisma.campaign.findMany({
    where: { id: { in: ids }, businessId },
    select: { id: true, name: true },
    orderBy: [{ startAt: "desc" }, { id: "desc" }],
    take: CAMPAIGNS,
  });
  return campaigns.map(({ id, name }) => {
    const said = (reply: string) => rows.find((row) => row.campaignId === id && row.reply === reply)?._count ?? 0;
    return { campaignId: id, name, cancelled: said("CANCELLED"), callMe: said("CALL_ME") };
  });
}

/** How it goes: the last seven days, today, and who needs an answer. */
async function get({ business: { id } }: Customer): Promise<OverviewView> {
  const [days, today, answers, latest] = await Promise.all([daysOf(id), todayOf(id), answersOf(id), latestOf({ businessId: id, isTest: false }, LATEST)]);
  return { days, today, answers, latest };
}

export const OverviewService = { get };
