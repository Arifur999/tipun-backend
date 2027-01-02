import { inBackground } from "../../lib/background.js";
import { lockBusiness } from "../../lib/lockBusiness.js";
import { readPlatform } from "../../lib/platform.js";
import { prisma } from "../../lib/prisma.js";
import { countTry, type Limit } from "../../lib/throttle.js";
import { plain } from "../../utils/visible.js";
import { rulesMetBy, sitesIn } from "../sms/sms.rules.js";

/** So many times in a day, and a text that would hold a campaign back is worth a look */
const DOUBTFUL = 100;
/** So many times, and any text is. Every further thousand looks again, in case writing it down failed. */
const MANY = 1000;
/** Only counts, and never refuses anything */
export const SAME_TEXT: Limit = { name: "watch:same", max: Infinity, minutes: 24 * 60 };

/**
 * What stays the same when software writes to many people: the longest part between two signs, without digits.
 * "Dear Karim, your parcel 4512 has left our shop." and the same to Rahima are one text.
 */
export function shapeOf(text: string) {
  const parts = plain(text)
    .toLowerCase()
    .replace(/\p{Nd}+/gu, "")
    .split(/[\n.,;:!?।]+/)
    .map((part) => part.replace(/\s+/g, " ").trim());
  return parts.reduce((longest, part) => (part.length > longest.length ? part : longest), "");
}

interface Sent {
  businessId: string;
  apiKeyId: string;
  text: string;
}

async function count({ businessId, apiKeyId, text }: Sent) {
  const shape = shapeOf(text);
  const times = await countTry(SAME_TEXT, `${businessId}:${shape}`);
  if (times !== DOUBTFUL && times % MANY !== 0) return;
  const [{ rulesOff }, { knownLinks }] = await Promise.all([
    readPlatform(),
    prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { knownLinks: true } }),
  ]);
  const doubtsOf = (one: string, sites: string[] = []) => rulesMetBy(one, [...knownLinks, ...sites]).filter((rule) => !rulesOff.includes(rule));
  if (times === DOUBTFUL ? doubtsOf(text).length === 0 : rulesOff.includes("MANY")) return;
  await prisma.$transaction(async (tx) => {
    await lockBusiness(tx, businessId);
    const before = await tx.flag.findMany({ where: { businessId, rule: "BULK", OR: [{ closedAt: null }, { ending: "FINE" }] }, select: { text: true } });
    // One of us has looked at it already, or is about to. The same words with another link are a new text.
    const hasNews = (known: string) => doubtsOf(text, sitesIn(known)).some((rule) => rule === "LINK" || !doubtsOf(known).includes(rule));
    if (!before.some((flag) => shapeOf(flag.text) === shape && !hasNews(flag.text)))
      await tx.flag.create({ data: { businessId, apiKeyId, kind: "API", rule: "BULK", text, times } });
  });
}

/**
 * Campaigns are looked at before they start, but software can send the same SMS to thousands, one at a time. Such a text goes into the
 * list of the Super Admin. Nothing is stopped, and the customer hears nothing about it: most of them are an honest shop with many orders.
 */
export const noteSame = (sent: Sent) => inBackground("Counting the same SMS", () => count(sent));
