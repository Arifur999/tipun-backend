import type { Prisma } from "../../../generated/prisma/client.js";
import { ACTIONS, logActivity, type Action, type ActionGroup } from "../../lib/activity.js";
import { prisma } from "../../lib/prisma.js";
import type { Paging } from "../../shared/paging.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import type { LogView } from "./admin.interface.js";

const actionsOf = (group: ActionGroup) => (Object.keys(ACTIONS) as Action[]).filter((action) => ACTIONS[action] === group);

/** "team" is what we did ourselves. */
const tabs = {
  all: {},
  team: { user: { role: "SUPER_ADMIN" } },
  login: { action: { in: actionsOf("login") } },
  kyc: { action: { in: actionsOf("kyc") } },
  money: { action: { in: actionsOf("money") } },
  sending: { action: { in: actionsOf("sending") } },
} satisfies Record<string, Prisma.ActivityLogWhereInput>;
export const LOG_TABS = Object.keys(tabs) as [keyof typeof tabs];

/** Logging in belongs to a person and not to a business, so for one customer both are looked up. */
const about = (businessId: string): Prisma.ActivityLogWhereInput => ({
  OR: [{ businessId }, { businessId: null, user: { memberships: { some: { businessId } } } }],
});

const shown = { user: { select: { name: true, role: true } }, business: { select: { id: true, name: true } } } as const;

/** More does not go into one file. */
const MAX_IN_FILE = 5_000;

async function list(tab: keyof typeof tabs, businessId: string | null, { take, skip }: Pick<Paging, "take" | "skip">) {
  const where = { AND: [tabs[tab], businessId ? about(businessId) : {}] };
  const [rows, total] = await Promise.all([
    prisma.activityLog.findMany({ where, include: shown, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.activityLog.count({ where }),
  ]);
  const entries = rows.map(({ id, action, note, user, business, ipAddress, createdAt }): LogView => ({
    id,
    action: action as Action,
    note,
    who: user,
    business,
    ip: ipAddress,
    at: createdAt,
  }));
  return { entries, total };
}

/** The newest entries at once, for the Excel file. Taking the log along is written in the log too. */
async function file(tab: keyof typeof tabs, businessId: string | null, admin: Me, visitor: Visitor) {
  const { entries } = await list(tab, businessId, { take: MAX_IN_FILE, skip: 0 });
  await logActivity({ action: "log.downloaded", userId: admin.id, businessId: businessId ?? undefined, visitor });
  return entries;
}

export const LogService = { list, file };
