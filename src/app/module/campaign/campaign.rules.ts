import { inPieces } from "../../lib/pieces.js";
import { readPlatform } from "../../lib/platform.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { rulesMetBy, TEXT_RULES } from "../sms/sms.rules.js";

/** What can hold a campaign back: something in its text, or far more people than this customer usually writes to. */
export const RULES = [...TEXT_RULES, "MANY"] as const;
export type Rule = (typeof RULES)[number];

/** Up to this many people in a day is never "far more than usual" */
const USUAL = 1000;
const FAR_MORE = 5;
const DAY = 86_400_000;

/** So many SMS an admin reads before deciding */
const EXAMPLES = 3;

/**
 * Looks at every text as it would go out, because a name in a list can hold a link as well. Also picks what an admin has to read:
 * one SMS for every rule first, so a harmless link does not hide a lottery, and simply the first few when none met a rule.
 */
export async function doubtsAbout(businessId: string, messages: { text: string }[]) {
  const [{ rulesOff }, { knownLinks }] = await Promise.all([
    readPlatform(),
    prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { knownLinks: true } }),
  ]);
  const texts = [...new Set(messages.map(({ text }) => text))];
  const firstOf = new Map<Rule, string>();
  const doubtful: string[] = [];
  for await (const piece of inPieces(texts))
    for (const text of piece) {
      const met = rulesMetBy(text, knownLinks).filter((rule) => !rulesOff.includes(rule));
      for (const rule of met) if (!firstOf.has(rule)) firstOf.set(rule, text);
      if (met.length > 0 && doubtful.length < EXAMPLES) doubtful.push(text);
    }
  const doubts = RULES.filter((rule) => firstOf.has(rule));
  const shown = new Set([...doubts.map((rule) => firstOf.get(rule) ?? ""), ...doubtful]);
  return { doubts, examples: [...(shown.size > 0 ? shown : texts)].slice(0, EXAMPLES) };
}

/**
 * Far more people than this customer usually writes to. Everyone they write to in a day counts, so cutting a big list into small ones does not help.
 * Call it after payFor() in the same transaction: that one locks the customer, so campaigns that start at the same moment see each other.
 */
export async function isFarMore(tx: Tx, businessId: string) {
  if ((await readPlatform(tx)).rulesOff.includes("MANY")) return false;
  const since = new Date(Date.now() - DAY);
  const today = await tx.campaign.aggregate({
    where: { businessId, startAt: { gte: since }, status: { in: ["REVIEW", "ACTIVE", "PAUSED", "FINISHED"] } },
    _sum: { people: true },
  });
  // Cancelling one just before its end does not make what went out unsent
  const cancelled = await tx.sms.count({ where: { businessId, campaign: { status: "CANCELLED" }, status: "SENT", claimedAt: { gte: since } } });
  const biggest = await tx.campaign.aggregate({ where: { businessId, status: "FINISHED" }, _max: { people: true } });
  const all = (today._sum.people ?? 0) + cancelled;
  return all > USUAL && all > FAR_MORE * (biggest._max.people ?? 0);
}
