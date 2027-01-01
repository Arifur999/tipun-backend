import type { Prisma } from "../../../generated/prisma/client.js";
import { logActivity, type Action } from "../../lib/activity.js";
import { spentToday } from "../../lib/dailySpend.js";
import { readPlatform } from "../../lib/platform.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import type { ActivityView, SafetyView } from "./safety.interface.js";
import { SAFETY_LIMITS } from "./safety.limits.js";
import type { LimitInput } from "./safety.validation.js";

async function get(me: Customer): Promise<SafetyView> {
  const [business, platform] = await Promise.all([prisma.business.findUniqueOrThrow({ where: { id: me.business.id } }), readPlatform()]);
  return {
    stoppedAt: business.stoppedAt,
    stoppedByUs: platform.stoppedAt !== null,
    dailyLimit: business.dailyLimit?.toFixed(2) ?? null,
    spentToday: spentToday(business),
  };
}

/** Nothing goes out from this moment on, not from campaigns and not from API keys. No password: in an emergency every second counts. */
async function stop(me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.business.updateMany({ where: { id: businessId, stoppedAt: null }, data: { stoppedAt: new Date() } });
    if (count > 0) await logActivity({ action: "sending.stopped", userId: me.id, businessId, visitor }, tx);
  });
}

/** Asks for the password, so whoever got hold of an open browser cannot undo the stop. */
async function allow({ password }: { password: string }, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await countTry(SAFETY_LIMITS.change, businessId);
  await requirePassword(password, me, visitor);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.business.updateMany({ where: { id: businessId, stoppedAt: { not: null } }, data: { stoppedAt: null } });
    if (count > 0) await logActivity({ action: "sending.allowed", userId: me.id, businessId, visitor }, tx);
  });
}

async function setLimit({ dailyLimit, password }: LimitInput, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await countTry(SAFETY_LIMITS.change, businessId);
  await requirePassword(password, me, visitor);
  await prisma.$transaction(async (tx) => {
    await tx.business.update({ where: { id: businessId }, data: { dailyLimit } });
    await logActivity({ action: "limit.changed", userId: me.id, businessId, visitor }, tx);
  });
}

/** What we look at ourselves is nothing the customer did or has to know. A campaign that waited for us was just "in line" for them. */
const OURS: string[] = [
  "kyc.opened",
  "kyc.nid_seen",
  "log.downloaded",
  "messages.read",
  "number.searched",
  "watch.fine",
  "campaign.released",
  "link.forgotten",
] satisfies Action[];
const FROM_STRANGERS: string[] = ["login.blocked", "login.code_blocked"] satisfies Action[];

function whoDid(action: string, role: string | undefined): ActivityView["by"] {
  if (FROM_STRANGERS.includes(action)) return "UNKNOWN";
  return role === "SUPER_ADMIN" ? "TIPUN" : "YOU";
}

/** What happened in this account, newest first. Logging in belongs to a person and not to a business, so both are looked up. */
async function activity(me: Customer, { take, skip }: Paging) {
  const where: Prisma.ActivityLogWhereInput = {
    OR: [{ businessId: me.business.id }, { userId: me.id, businessId: null }],
    action: { notIn: OURS },
  };
  const [rows, total] = await Promise.all([
    prisma.activityLog.findMany({ where, include: { user: { select: { role: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.activityLog.count({ where }),
  ]);
  const entries = rows.map(({ id, action, user, ipAddress, userAgent, createdAt }): ActivityView => {
    const by = whoDid(action, user?.role);
    const place = by === "TIPUN" ? { ip: null, userAgent: null } : { ip: ipAddress, userAgent };
    return { id, action: action as Action, by, ...place, at: createdAt };
  });
  return { entries, total };
}

export const SafetyService = { get, stop, allow, setLimit, activity };
