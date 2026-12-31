import type { Campaign } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { changePlatform, readPlatform } from "../../lib/platform.js";
import { prisma } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { rememberable } from "../sms/sms.rules.js";
import type { ReviewView } from "./campaign.interface.js";
import { RULES, type Rule } from "./campaign.rules.js";
import { RunService } from "./campaign.run.js";

/** The campaigns that wait for us, the one that waits longest first. */
async function waiting({ take, skip }: Paging) {
  const where = { status: "REVIEW" as const };
  const [rows, total] = await Promise.all([
    prisma.campaign.findMany({
      where,
      include: {
        business: { select: { id: true, name: true, kind: true, createdAt: true } },
        messages: { take: 3, orderBy: { id: "asc" }, select: { text: true } },
      },
      orderBy: { updatedAt: "asc" },
      take,
      skip,
    }),
    prisma.campaign.count({ where }),
  ]);
  const campaigns = rows.map(({ id, business, messages, text, people, held, doubts, startAt, updatedAt }): ReviewView => ({
    id,
    business,
    text,
    examples: messages.map((message) => message.text),
    people,
    held: held.toFixed(2),
    doubts,
    startAt,
    since: updatedAt,
  }));
  return { campaigns, total };
}

const decide = (id: string, data: Partial<Campaign>) => ({ where: { id, status: "REVIEW" as const }, data });

/** Lets it go out. The websites in it are known for this customer from now on. */
async function release(id: string, admin: Me, visitor: Visitor) {
  await prisma.$transaction(async (tx) => {
    const [campaign] = await tx.campaign.updateManyAndReturn(decide(id, { status: "ACTIVE" }));
    if (!campaign) throw new AppError("ALREADY_DONE");
    const { businessId, name, text } = campaign;
    const { knownLinks } = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { knownLinks: true } });
    await tx.business.update({ where: { id: businessId }, data: { knownLinks: [...new Set([...knownLinks, ...rememberable(text)])] } });
    await logActivity({ action: "campaign.released", userId: admin.id, businessId, note: name, visitor }, tx);
  });
}

/** Does not let it go out. The money comes back and the customer reads why. */
async function refuse(id: string, reason: string, admin: Me, visitor: Visitor) {
  const businessId = await prisma.$transaction(async (tx) => {
    const [campaign] = await tx.campaign.updateManyAndReturn(decide(id, { status: "CANCELLED", refusedFor: reason }));
    if (!campaign) throw new AppError("ALREADY_DONE");
    await tx.sms.updateMany({ where: { campaignId: id, status: "QUEUED" }, data: { status: "CANCELLED" } });
    await logActivity({ action: "campaign.refused", userId: admin.id, businessId: campaign.businessId, note: `${campaign.name}: ${reason}`, visitor }, tx);
    return campaign.businessId;
  });
  await RunService.settle(id);
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  inBackground("SMS about a refused campaign", () => sms.send(user.phone, smsText.campaignRefused(user.language, reason)));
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

export const ReviewService = { waiting, release, refuse, rules, setRules };
