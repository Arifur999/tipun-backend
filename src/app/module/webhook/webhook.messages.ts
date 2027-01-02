import type { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer } from "../auth/auth.interface.js";
import { CLAIM_MINUTES } from "./webhook.events.js";
import type { MissedView } from "./webhook.interface.js";
import { WEBHOOK_LIMITS } from "./webhook.limits.js";

/** The customer's server did not take it at the first try */
const missed = (businessId: string) =>
  ({ businessId, OR: [{ status: "FAILED" }, { status: "WAITING", attempts: { gt: 0 } }] }) satisfies Prisma.WebhookEventWhereInput;

export const countMissed = (businessId: string) => prisma.webhookEvent.count({ where: missed(businessId) });

/** Messages that did not arrive, newest first. They are deleted after 30 days. */
async function list({ business }: Customer, { take, skip }: Paging) {
  const where = missed(business.id);
  const [rows, total] = await Promise.all([
    prisma.webhookEvent.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.webhookEvent.count({ where }),
  ]);
  const messages = rows.map(({ id, body, status, lastStatus, nextAt, createdAt }): MissedView => {
    const { event, to } = JSON.parse(body) as Pick<MissedView, "event" | "to">;
    return { id, event, to, lastStatus, nextAt: status === "WAITING" ? nextAt : null, createdAt };
  });
  return { messages, total };
}

/**
 * Brings one of them again right now, or all of them, with the full number of tries. One whose turn comes within a few minutes is left
 * alone: it may be on its way at this moment, and would arrive twice. The minute more is for a clock that is not quite like the one of the database.
 */
async function again(id: string | null, { business }: Customer) {
  await countTry(WEBHOOK_LIMITS.again, business.id);
  const soon = new Date(Date.now() + (CLAIM_MINUTES + 1) * 60_000);
  const { count } = await prisma.webhookEvent.updateMany({
    where: { businessId: business.id, ...(id && { id }), OR: [{ status: "FAILED" }, { status: "WAITING", attempts: { gt: 0 }, nextAt: { gt: soon } }] },
    data: { status: "WAITING", attempts: 0, nextAt: new Date() },
  });
  if (count === 0) throw new AppError("ALREADY_DONE");
  return { count };
}

export const MissedService = { list, again };
