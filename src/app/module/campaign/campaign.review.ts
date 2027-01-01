import type { Campaign } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { lockBusiness } from "../../lib/lockBusiness.js";
import { smsText } from "../../lib/messages.js";
import { changePlatform, readPlatform } from "../../lib/platform.js";
import { prisma } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { rememberable } from "../sms/sms.rules.js";
import { raiseFlag, type Refusal } from "../watch/watch.flag.js";
import type { ReviewView } from "./campaign.interface.js";
import { RULES, type Rule } from "./campaign.rules.js";
import { dropWaiting, RunService } from "./campaign.run.js";

/** The campaigns that wait for us, the one that waits longest first. */
async function waiting({ take, skip }: Paging) {
  const where = { status: "REVIEW" as const };
  const [rows, total] = await Promise.all([
    prisma.campaign.findMany({
      where,
      include: {
        business: { select: { id: true, name: true, kind: true, createdAt: true } },
        voice: { select: { name: true } },
      },
      orderBy: { updatedAt: "asc" },
      take,
      skip,
    }),
    prisma.campaign.count({ where }),
  ]);
  const campaigns = rows.map(({ id, business, text, sender, people, held, doubts, examples, startAt, updatedAt, voice, callAfter }): ReviewView => ({
    ...{ id, business, text, sender, people, doubts, examples, startAt },
    held: held.toFixed(2),
    call: voice && callAfter ? { name: voice.name, after: callAfter } : null,
    since: updatedAt,
  }));
  return { campaigns, total };
}

const decide = (id: string, data: Partial<Campaign>) => ({ where: { id, status: "REVIEW" as const }, data });

/** "Only today" must not go out days later, just because we were slow. */
const TOO_LATE = 86_400_000;

/**
 * Lets it go out. The websites in it are known for this customer from now on. For someone who is suspended it stays paused,
 * and also when its time is long over: then the customer decides whether it still makes sense.
 */
async function release(id: string, admin: Me, visitor: Visitor) {
  const late = await prisma.$transaction(async (tx) => {
    const [campaign] = await tx.campaign.updateManyAndReturn(decide(id, { status: "ACTIVE" }));
    if (!campaign) throw new AppError("ALREADY_DONE");
    const { businessId, name, text, startAt } = campaign;
    // Two campaigns released at the same moment would each write down only their own links
    await lockBusiness(tx, businessId);
    const { knownLinks, suspendedAt } = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { knownLinks: true, suspendedAt: true } });
    const isLate = startAt !== null && startAt.getTime() < Date.now() - TOO_LATE;
    if (suspendedAt || isLate) await tx.campaign.update({ where: { id }, data: { status: "PAUSED" } });
    await tx.business.update({ where: { id: businessId }, data: { knownLinks: [...new Set([...knownLinks, ...rememberable(text)])] } });
    await logActivity({ action: "campaign.released", userId: admin.id, businessId, note: name, visitor }, tx);
    return isLate && !suspendedAt ? businessId : null;
  });
  if (late) await tellOwner(late, "SMS about a late campaign", (language) => smsText.campaignLate(language));
}

/** Does not let it go out. The money comes back and the customer reads why. */
async function refuse(id: string, { reason, harmful }: Refusal, admin: Me, visitor: Visitor) {
  const { businessId, text, userId } = await prisma.$transaction(async (tx) => {
    const [campaign] = await tx.campaign.updateManyAndReturn(decide(id, { status: "CANCELLED", refusedFor: reason }));
    if (!campaign) throw new AppError("ALREADY_DONE");
    await dropWaiting(tx, id);
    await logActivity({ action: "campaign.refused", userId: admin.id, businessId: campaign.businessId, note: `${campaign.name}: ${reason}`, visitor }, tx);
    return campaign;
  });
  await RunService.settle(id);
  if (harmful) await raiseFlag({ businessId, kind: "CAMPAIGN", rule: "MARKED", text, reason, userId });
  await tellOwner(businessId, "SMS about a refused campaign", (language) => (harmful ? smsText.warned : smsText.campaignRefused)(language, reason));
}

/** From now on a campaign with this link waits for us again. */
async function forgetLink(businessId: string, link: string, admin: Me, visitor: Visitor) {
  await prisma.$transaction(async (tx) => {
    const count = await tx.$executeRaw`
      UPDATE businesses SET "knownLinks" = array_remove("knownLinks", ${link}) WHERE id = ${businessId}::uuid AND ${link} = ANY("knownLinks")`;
    if (count === 0) throw new AppError("ALREADY_DONE");
    await logActivity({ action: "link.forgotten", userId: admin.id, businessId, note: link, visitor }, tx);
  });
}

const rules = async () => {
  const { rulesOff } = await readPlatform();
  return RULES.map((rule) => ({ rule, on: !rulesOff.includes(rule) }));
};

async function setRules({ off, password }: { off: Rule[]; password: string }, admin: Me, visitor: Visitor) {
  await requirePassword(password, admin, visitor);
  await prisma.$transaction(async (tx) => {
    await changePlatform(tx, { rulesOff: off });
    await logActivity({ action: "rules.changed", userId: admin.id, note: `off: ${off.join(", ") || "-"}`, visitor }, tx);
  });
}

export const ReviewService = { waiting, release, refuse, forgetLink, rules, setRules };
