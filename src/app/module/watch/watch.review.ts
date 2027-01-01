import type { Flag, Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { closeFlags } from "./watch.flag.js";
import type { FlagView, SentTextView, WatchedView } from "./watch.interface.js";

const DAY = 86_400_000;
/** How many of the closed ones. Everything open is shown, because a decision counts for all of it. There are never more than MAX_OPEN for each rule. */
const SHOWN = 5;

const tabs = { open: { closedAt: null }, done: { closedAt: { not: null } } } satisfies Record<string, Prisma.FlagWhereInput>;
export const WATCH_TABS = Object.keys(tabs) as [keyof typeof tabs];

/** What can hold back their sending comes first. */
const worstFirst = (a: Flag, b: Flag) => Number(b.rule === "HARM") - Number(a.rule === "HARM");

/** How many customers wait for a decision. One of them who goes on trying is nothing new. */
export async function whatWaits() {
  const [waiting] = await prisma.$queryRaw<[{ count: number; newest: Date | null }]>`
    SELECT COUNT(*)::int AS count, MAX(first) AS newest
    FROM (SELECT MIN("createdAt") AS first FROM flags WHERE "closedAt" IS NULL GROUP BY "businessId") AS customers`;
  return waiting;
}

type FlagRow = Flag & { user: { name: string } | null; apiKey: { name: string } | null };
const flagView = ({ id, kind, rule, text, times, user, apiKey, createdAt, lastAt, ending, reason }: FlagRow): FlagView => ({
  ...{ id, kind, rule, text, times, lastAt, ending, reason },
  who: user?.name ?? apiKey?.name ?? null,
  firstAt: createdAt,
});

const OWNER = { where: { role: "OWNER" }, select: { user: { select: { name: true, phone: true } } } } as const;

async function watched(tab: keyof typeof tabs, businessId: string, times: number): Promise<WatchedView> {
  const [business, before] = await Promise.all([
    prisma.business.findUniqueOrThrow({
      where: { id: businessId },
      select: {
        ...{ id: true, name: true, kind: true, createdAt: true, heldAt: true, suspendedAt: true, members: OWNER },
        flags: {
          where: tabs[tab],
          orderBy: [{ lastAt: "desc" }, { id: "desc" }],
          ...(tab === "done" && { take: SHOWN }),
          include: { user: { select: { name: true } }, apiKey: { select: { name: true } } },
        },
      },
    }),
    prisma.activityLog.count({ where: { businessId, action: { in: ["customer.warned", "customer.suspended"] } } }),
  ]);
  const { id, name, kind, createdAt, heldAt, suspendedAt, members, flags } = business;
  return {
    business: { id, name, kind, createdAt },
    owner: members[0]?.user ?? { name: "", phone: "" },
    ...{ heldAt, suspendedAt, times, before },
    seenAt: flags[0]?.lastAt ?? null,
    flags: [...flags].sort(worstFirst).map(flagView),
  };
}

/** One entry for each customer, whoever tried last first. */
async function list(tab: keyof typeof tabs, { take, skip }: Paging) {
  const [groups, total] = await Promise.all([
    prisma.flag.groupBy({
      by: ["businessId"],
      where: tabs[tab],
      _sum: { times: true },
      orderBy: [{ _max: { lastAt: "desc" } }, { businessId: "desc" }],
      take,
      skip,
    }),
    prisma.business.count({ where: { flags: { some: tabs[tab] } } }),
  ]);
  return { watched: await Promise.all(groups.map(({ businessId, _sum }) => watched(tab, businessId, _sum.times ?? 0))), total };
}

interface Decision {
  seenAt: Date;
  reason: string | null;
  password: string;
}

/**
 * Nothing wrong after all, or a warning with a reason. Counts only for what was on the screen, so a new try stays in the list.
 * Both can turn the sending of this customer on again, so they need the password.
 * Shutting the customer out is CustomerService.suspend(), which closes everything.
 */
async function decide(businessId: string, { seenAt, reason, password }: Decision, admin: Me, visitor: Visitor) {
  if (!(await prisma.business.count({ where: { id: businessId } }))) throw new AppError("NOT_FOUND");
  await requirePassword(password, admin, visitor);
  await prisma.$transaction(async (tx) => {
    const count = await closeFlags(tx, businessId, { ending: reason === null ? "FINE" : "WARNED", reason, until: seenAt });
    if (count === 0) throw new AppError("ALREADY_DONE");
    const action = reason === null ? "watch.fine" : "customer.warned";
    await logActivity({ action, userId: admin.id, businessId, note: reason ?? undefined, visitor }, tx);
  });
  if (reason !== null) await tellOwner(businessId, "A warning by SMS", (language) => smsText.warned(language, reason));
}

const HOUR = 3_600_000;

/** Every look at what a customer sent is written down, once an hour. */
async function writeLook(businessId: string, admin: Me, visitor: Visitor) {
  const look = { action: "messages.read" as const, userId: admin.id, businessId };
  if (await prisma.activityLog.count({ where: { ...look, createdAt: { gte: new Date(Date.now() - HOUR) } } })) return;
  await logActivity({ ...look, visitor });
}

/** What a customer sent in the last 30 days, without the numbers it went to. A campaign is one line, however many people got it. */
async function sentTexts(businessId: string, { take, skip }: Paging, admin: Me, visitor: Visitor) {
  if (!(await prisma.business.count({ where: { id: businessId } }))) throw new AppError("NOT_FOUND");
  await writeLook(businessId, admin, visitor);
  const since = new Date(Date.now() - 30 * DAY);
  const rows = await prisma.$queryRaw<(SentTextView & { total: number })[]>`
    SELECT COALESCE(campaigns.text, sms.text) AS text, campaigns.name AS campaign, count(*)::int AS count, max(sms."createdAt") AS "lastAt",
      (count(*) OVER ())::int AS total
    FROM sms LEFT JOIN campaigns ON campaigns.id = sms."campaignId"
    WHERE sms."businessId" = ${businessId}::uuid AND NOT sms."isTest" AND sms."createdAt" >= ${since}
    GROUP BY 1, campaigns.id ORDER BY "lastAt" DESC, 1 LIMIT ${take} OFFSET ${skip}`;
  return { texts: rows.map(({ text, campaign, count, lastAt }): SentTextView => ({ text, campaign, count, lastAt })), total: rows[0]?.total ?? 0 };
}

export const WatchReview = { list, decide, sentTexts };
