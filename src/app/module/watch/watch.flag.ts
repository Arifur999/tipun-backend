import type { FlagEnding, FlagKind } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { inBackground } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { inPieces } from "../../lib/pieces.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { isClearScam } from "../sms/sms.rules.js";
import { isHarmful } from "./watch.words.js";

const DAY = 86_400_000;
/** So many different harmful texts, or so many tries together, and nothing of this customer goes out until a Super Admin has looked */
const HOLD_AFTER = { texts: 3, tries: 10 };
/** So many open ones for each rule. A longer list says nothing new. */
const MAX_OPEN = 50;
const MAX_TEXT = 1000;

interface Try {
  businessId: string;
  kind: FlagKind;
  rule: "HARM" | "SCAM" | "MARKED";
  text: string;
  /** What one of us wrote to the customer about it */
  reason?: string;
  /** Who pressed the button, or the key their software used */
  userId?: string | null;
  apiKeyId?: string;
}

/** Why something does not go out. Harmful puts the customer in the list of accounts to watch. */
export interface Refusal {
  reason: string;
  harmful: boolean;
}

const lock = (tx: Tx, businessId: string) => tx.$queryRaw`SELECT 1 FROM businesses WHERE id = ${businessId}::uuid FOR UPDATE`;

/** Writes the try down. The same text again only counts up. Says whether the customer has to hear about it. */
async function write(tx: Tx, { text, ...about }: Try) {
  const { businessId, rule, kind } = about;
  await lock(tx, businessId);
  // Each rule has its own room, so many scams do not hide a threat
  const open = { businessId, rule, closedAt: null };
  const recently = await tx.flag.count({ where: { businessId, rule: { not: "MARKED" }, lastAt: { gte: new Date(Date.now() - DAY) } } });
  const { count: again } = await tx.flag.updateMany({ where: { ...open, kind, text }, data: { times: { increment: 1 }, lastAt: new Date() } });
  if (again === 0 && (await tx.flag.count({ where: open })) < MAX_OPEN) await tx.flag.create({ data: { ...about, text } });
  const { _count, _sum } = await tx.flag.aggregate({ where: { ...open, rule: "HARM" }, _count: true, _sum: { times: true } });
  const isTooMuch = _count >= HOLD_AFTER.texts || (_sum.times ?? 0) >= HOLD_AFTER.tries;
  const { count: held } = isTooMuch ? await tx.business.updateMany({ where: { id: businessId, heldAt: null }, data: { heldAt: new Date() } }) : { count: 0 };
  return { isFirst: recently === 0, isNowHeld: held > 0 };
}

/**
 * Puts something a customer tried in the list of the Super Admin. The owner gets a warning, once a day at most.
 * It never says that we look at the account.
 */
export async function raiseFlag(tried: Try) {
  const { isFirst, isNowHeld } = await prisma.$transaction((tx) => write(tx, { ...tried, text: tried.text.slice(0, MAX_TEXT) }));
  if (tried.rule === "MARKED" || !(isFirst || isNowHeld)) return;
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId: tried.businessId, role: "OWNER" }, include: { user: true } });
  const words = isNowHeld ? smsText.sendingHeld : smsText.notAllowed;
  inBackground("A warning by SMS", () => sms.send(user.phone, words(user.language)));
}

type Who = Pick<Try, "businessId" | "kind" | "userId" | "apiKeyId"> & {
  /** Someone who writes software tries things out with a test key. It answers the same, and nobody gets a warning. */
  isTest?: boolean;
};

async function forbid(texts: string[], looksWrong: (text: string) => boolean, rule: "HARM" | "SCAM", { isTest = false, ...who }: Who) {
  for await (const piece of inPieces(texts)) {
    const text = piece.find(looksWrong);
    if (text === undefined) continue;
    if (!isTest) await raiseFlag({ ...who, rule, text });
    throw new AppError(rule === "HARM" ? "TEXT_HARMFUL" : "TEXT_NOT_ALLOWED");
  }
}

/** Refuses texts that threaten or abuse someone, before anything is sent or charged. */
export const forbidHarm = (texts: string[], who: Who) => forbid(texts, isHarmful, "HARM", who);

/** The same for scams. How strict that is depends on where the text comes from, because nobody reads what software sends. */
export const forbidScam = (texts: string[], who: Who, looksWrong = isClearScam) => forbid(texts, looksWrong, "SCAM", who);

/** Closes what a Super Admin has looked at. With no harmful text left, the customer may send again. */
export async function closeFlags(tx: Tx, businessId: string, { ending, reason = null, until }: { ending: FlagEnding; reason?: string | null; until?: Date }) {
  await lock(tx, businessId);
  const { count } = await tx.flag.updateMany({
    where: { businessId, closedAt: null, ...(until && { lastAt: { lte: until } }) },
    data: { closedAt: new Date(), ending, reason },
  });
  if ((await tx.flag.count({ where: { businessId, closedAt: null, rule: "HARM" } })) === 0)
    await tx.business.updateMany({ where: { id: businessId, heldAt: { not: null } }, data: { heldAt: null } });
  return count;
}
