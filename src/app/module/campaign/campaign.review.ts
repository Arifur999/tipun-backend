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
import { rememberable, rulesMetBy, TEXT_RULES } from "../sms/sms.rules.js";
import { raiseFlag, type Refusal } from "../watch/watch.flag.js";
import type { ReviewView } from "./campaign.interface.js";
import { RULES, type Rule } from "./campaign.rules.js";
import { dropWaiting, RunService } from "./campaign.run.js";

const EXAMPLES = 3;

/**
 * What an admin reads before deciding: the SMS that met a rule, because a name far down in the list can hold the link.
 * Only when none did, as with too many people, it is simply the first few.
 */
async function examplesOf(campaignId: string, knownLinks: string[]) {
  const messages = await prisma.sms.findMany({ where: { campaignId }, orderBy: { id: "asc" }, select: { text: true } });
  const texts = [...new Set(messages.map(({ text }) => text))];
  const doubtful = texts.map((text) => ({ text, rules: rulesMetBy(text, knownLinks) })).filter(({ rules }) => rules.length > 0);
  // One for every rule first, so a harmless link does not hide a lottery
  const perRule = TEXT_RULES.flatMap((rule) => doubtful.find(({ rules }) => rules.includes(rule))?.text ?? []);
  const shown = [...new Set([...perRule, ...doubtful.map(({ text }) => text)])];
  return (shown.length > 0 ? shown : texts).slice(0, EXAMPLES);
}

/** The campaigns that wait for us, the one that waits longest first. */
async function waiting({ take, skip }: Paging) {
  const where = { status: "REVIEW" as const };
  const [rows, total] = await Promise.all([
    prisma.campaign.findMany({
      where,
      include: {
        business: { select: { id: true, name: true, kind: true, createdAt: true, knownLinks: true } },
        voice: { select: { name: true } },
      },
      orderBy: { updatedAt: "asc" },
      take,
      skip,
    }),
    prisma.campaign.count({ where }),
  ]);
  type Waiting = (typeof rows)[number];
  const viewOf = async ({ id, business: { knownLinks, ...business }, text, sender, people, held, doubts, startAt, updatedAt, voice, callAfter }: Waiting) => ({
    ...{ id, business, text, sender, people, doubts, startAt },
    examples: await examplesOf(id, knownLinks),
    held: held.toFixed(2),
    call: voice && callAfter ? { name: voice.name, after: callAfter } : null,
    since: updatedAt,
  });
  const campaigns: ReviewView[] = await Promise.all(rows.map(viewOf));
  return { campaigns, total };
}

const decide = (id: string, data: Partial<Campaign>) => ({ where: { id, status: "REVIEW" as const }, data });

/** Lets it go out. The websites in it are known for this customer from now on. For someone who is suspended it stays paused. */
async function release(id: string, admin: Me, visitor: Visitor) {
  await prisma.$transaction(async (tx) => {
    const [campaign] = await tx.campaign.updateManyAndReturn(decide(id, { status: "ACTIVE" }));
    if (!campaign) throw new AppError("ALREADY_DONE");
    const { businessId, name, text } = campaign;
    const { knownLinks, suspendedAt } = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { knownLinks: true, suspendedAt: true } });
    if (suspendedAt) await tx.campaign.update({ where: { id }, data: { status: "PAUSED" } });
    await tx.business.update({ where: { id: businessId }, data: { knownLinks: [...new Set([...knownLinks, ...rememberable(text)])] } });
    await logActivity({ action: "campaign.released", userId: admin.id, businessId, note: name, visitor }, tx);
  });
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
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  inBackground("SMS about a refused campaign", () => sms.send(user.phone, (harmful ? smsText.warned : smsText.campaignRefused)(user.language, reason)));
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
