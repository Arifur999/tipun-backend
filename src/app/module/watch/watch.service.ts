import { prisma } from "../../lib/prisma.js";
import type { Customer } from "../auth/auth.interface.js";
import type { WarningView } from "./watch.interface.js";

/** How long a warning stays on the screen */
const REMEMBERED = 7 * 86_400_000;

/** The newest warning of this customer. It says what went wrong and what can happen, and nothing about us looking at the account. */
async function mine(me: Customer): Promise<WarningView> {
  const businessId = me.business.id;
  const [{ heldAt }, last] = await Promise.all([
    prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { heldAt: true } }),
    // The same SMS to many people is no mistake of theirs, unless one of us said so
    prisma.flag.findFirst({
      where: { businessId, lastAt: { gte: new Date(Date.now() - REMEMBERED) }, OR: [{ closedAt: null, rule: { not: "BULK" } }, { ending: "WARNED" }] },
      orderBy: { lastAt: "desc" },
    }),
  ]);
  return { held: heldAt !== null, warning: last && { kind: last.kind, text: last.text, at: last.lastAt, reason: last.reason } };
}

export const WatchService = { mine };
