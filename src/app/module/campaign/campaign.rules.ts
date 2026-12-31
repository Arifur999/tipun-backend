import { readPlatform } from "../../lib/platform.js";
import { prisma } from "../../lib/prisma.js";
import { rulesMetBy, TEXT_RULES } from "../sms/sms.rules.js";

/** What can hold a campaign back: something in its text, or far more people than this customer usually writes to. */
export const RULES = [...TEXT_RULES, "MANY"] as const;
export type Rule = (typeof RULES)[number];

/** Up to this many people in a day is never "far more than usual" */
const USUAL = 1000;
const FAR_MORE = 5;
const DAY = 86_400_000;

/** Everyone this customer writes to in a day counts, so cutting a big list into small ones does not help. */
async function isFarMore(businessId: string, people: number) {
  const since = new Date(Date.now() - DAY);
  const [today, cancelled, biggest] = await Promise.all([
    prisma.campaign.aggregate({
      where: { businessId, startAt: { gte: since }, status: { in: ["REVIEW", "ACTIVE", "PAUSED", "FINISHED"] } },
      _sum: { people: true },
    }),
    // Cancelling one just before its end does not make what went out unsent
    prisma.sms.count({ where: { businessId, campaign: { status: "CANCELLED" }, status: "SENT", claimedAt: { gte: since } } }),
    prisma.campaign.aggregate({ where: { businessId, status: "FINISHED" }, _max: { people: true } }),
  ]);
  const all = people + (today._sum.people ?? 0) + cancelled;
  return all > USUAL && all > FAR_MORE * (biggest._max.people ?? 0);
}

/** Looks at every text as it would go out, because a name in a list can hold a link as well. */
export async function doubtsAbout(businessId: string, messages: { text: string }[]): Promise<Rule[]> {
  const [{ rulesOff }, { knownLinks }] = await Promise.all([
    readPlatform(),
    prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { knownLinks: true } }),
  ]);
  const met = new Set<Rule>(messages.flatMap(({ text }) => rulesMetBy(text, knownLinks)));
  if (await isFarMore(businessId, messages.length)) met.add("MANY");
  return RULES.filter((rule) => met.has(rule) && !rulesOff.includes(rule));
}
