import { Prisma } from "../../../generated/prisma/client.js";
import { logActivity } from "../../lib/activity.js";
import { startOfDhakaDay } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { normalizePhone } from "../../utils/phone.js";
import type { Customer, Me, Visitor } from "../auth/auth.interface.js";
import { about, viewOf } from "../overview/overview.latest.js";
import type { FoundView, SentView } from "./sent.interface.js";
import { SENT_LIMITS } from "./sent.limits.js";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const [ALL, NONE] = [Prisma.sql`TRUE`, Prisma.sql`FALSE`];

/** Which SMS and which calls each tab shows */
const tabs = {
  all: { sms: ALL, calls: ALL },
  sms: { sms: Prisma.sql`NOT "isCode"`, calls: NONE },
  codes: { sms: Prisma.sql`"isCode"`, calls: NONE },
  calls: { sms: NONE, calls: ALL },
  unsent: { sms: Prisma.sql`status = 'REFUSED'`, calls: Prisma.sql`status IN ('MISSED', 'REFUSED')` },
} satisfies Record<string, { sms: Prisma.Sql; calls: Prisma.Sql }>;
export const SENT_TABS = Object.keys(tabs) as [keyof typeof tabs];

const FREE = ["REFUSED", "MISSED", "NOT_NEEDED", "STOPPED", "CANCELLED"];
const costOf = ({ status, price }: { status: string; price: Prisma.Decimal }) => (FREE.includes(status) ? "0.00" : price.toFixed(2));
const withBusiness = { ...about, price: true, business: { select: { id: true, name: true } } } as const;

/** SMS and calls that have left us, mixed, the newest first. Nothing of a test key, which never reaches anybody. */
async function search(where: Prisma.Sql[], tab: keyof typeof tabs, { take, skip }: Paging) {
  const both = Prisma.join([Prisma.sql`NOT "isTest"`, Prisma.sql`"claimedAt" IS NOT NULL`, ...where], " AND ");
  const sent = Prisma.sql`(
    SELECT id, "claimedAt" FROM sms WHERE ${both} AND ${tabs[tab].sms}
    UNION ALL
    SELECT id, "claimedAt" FROM calls WHERE ${both} AND ${tabs[tab].calls}
  ) AS sent`;
  const [rows, [all]] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>`SELECT id FROM ${sent} ORDER BY "claimedAt" DESC, id DESC LIMIT ${take} OFFSET ${skip}`,
    prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ${sent}`,
  ]);
  const ids = { where: { id: { in: rows.map(({ id }) => id) } } };
  const [sms, calls] = await Promise.all([
    prisma.sms.findMany({ ...ids, select: { ...withBusiness, name: true, text: true, isCode: true, status: true, reply: true } }),
    prisma.call.findMany({
      ...ids,
      select: { ...withBusiness, status: true, pressed: true, seconds: true, sms: { select: { name: true } }, voice: { select: { name: true } } },
    }),
  ]);
  const views = new Map<string, FoundView>();
  for (const { isCode, status, reply, name, text, business, ...row } of sms) {
    const kind = isCode ? ("CODE" as const) : ("SMS" as const);
    views.set(row.id, { ...viewOf(row), kind, status, reply, name, what: text, seconds: null, cost: costOf({ status, price: row.price }), business });
  }
  for (const { status, pressed, seconds, sms: before, voice, business, ...row } of calls) {
    const more = { name: before?.name ?? null, what: voice?.name ?? null, seconds, cost: costOf({ status, price: row.price }) };
    views.set(row.id, { ...viewOf(row), kind: "CALL", status, pressed, ...more, business });
  }
  return { found: rows.flatMap(({ id }) => views.get(id) ?? []), total: all?.total ?? 0 };
}

interface Look {
  tab: keyof typeof tabs;
  /** A whole mobile number, however it is written. Empty is everyone. */
  find: string;
  /** 2027-01-31 in Bangladesh, or null for any day */
  day: string | null;
}

/** What one customer sent, to whom, and what became of it. */
async function list({ tab, find, day }: Look, me: Customer, paging: Paging) {
  const where = [Prisma.sql`"businessId" = ${me.business.id}::uuid`];
  if (find) {
    const phone = normalizePhone(find);
    if (!phone) return { sent: [], total: 0 };
    where.push(Prisma.sql`phone = ${phone}`);
  }
  if (day) {
    const from = startOfDhakaDay(new Date(`${day}T12:00:00+06:00`));
    where.push(Prisma.sql`"claimedAt" >= ${from} AND "claimedAt" < ${new Date(from.getTime() + DAY)}`);
  }
  const { found, total } = await search(where, tab, paging);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return { sent: found.map(({ business, ...view }): SentView => view), total };
}

/**
 * For a Super Admin, when a person complains about an SMS or a call: everything this number got, whoever sent it.
 * Every number that was looked up is written down, once an hour.
 */
async function toNumber(find: string, admin: Me, visitor: Visitor, paging: Paging) {
  const phone = normalizePhone(find);
  if (!phone) return { found: [], total: 0 };
  await countTry(SENT_LIMITS.lookUp, admin.id);
  const look = { action: "number.searched" as const, userId: admin.id, note: phone };
  const isNew = (await prisma.activityLog.count({ where: { ...look, createdAt: { gte: new Date(Date.now() - HOUR) } } })) === 0;
  if (isNew) await logActivity({ ...look, visitor });
  return search([Prisma.sql`phone = ${phone}`], "all", paging);
}

export const SentService = { list, toNumber };
