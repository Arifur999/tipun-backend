import { randomInt } from "node:crypto";
import { env } from "../../../config/env.js";
import type { Campaign } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { callsAreOn } from "../../lib/call.js";
import { rateFor, type Rate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Customer } from "../auth/auth.interface.js";
import { priceOf, sendOne, smsRate, totalOf } from "../sms/sms.send.js";
import { countParts, fillIn, hasLink } from "../sms/sms.text.js";
import { feeOf } from "../wallet/wallet.fee.js";
import { forbidHarm, forbidScam } from "../watch/watch.flag.js";
import type { PriceView } from "./campaign.interface.js";
import { CAMPAIGN_LIMITS } from "./campaign.limits.js";
import type { CampaignInput } from "./campaign.validation.js";

/** No 0, O, 1, l or I, because some people type a link over from their phone */
const LINK_LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const makeLinkCode = () => Array.from({ length: 8 }, () => LINK_LETTERS[randomInt(LINK_LETTERS.length)]).join("");

function writeFor(person: { name: string | null; phone: string }, text: string, rate: Rate) {
  const linkCode = hasLink(text) ? makeLinkCode() : null;
  const filled = fillIn(text, { name: person.name, link: `${env.WEB_URL}/r/${linkCode}` });
  const parts = countParts(filled);
  return { phone: person.phone, name: person.name, text: filled, linkCode, parts, ...priceOf(parts, rate) };
}

const MINUTE = 60_000;
const LATE = 5 * MINUTE;

/** A plan for a time that is gone would go out at once. Someone who saw "tomorrow" on a page from last week does not want that. */
export function requireAhead(startAt: Date | null) {
  if (startAt && startAt.getTime() < Date.now() - LATE) throw new AppError("START_PASSED");
}

/** Every SMS a draft would send right now, without the people who asked to stop, and what a call to each of them would cost. */
export async function writeAll({ listId, text, sender, businessId, callAfter }: Pick<Campaign, "listId" | "text" | "sender" | "businessId" | "callAfter">) {
  // A list that was deleted in the meantime has nobody in it
  const people = listId
    ? await prisma.contact.findMany({ where: { list: { id: listId, businessId } }, select: { name: true, phone: true }, orderBy: { id: "asc" } })
    : [];
  const stopped = await prisma.stoppedNumber.findMany({ where: { businessId }, select: { phone: true } });
  const quiet = new Set(stopped.map(({ phone }) => phone));
  const rate = await smsRate(businessId, sender);
  const messages = people.filter(({ phone }) => !quiet.has(phone)).map((person) => ({ ...writeFor(person, text, rate), sender }));
  const smsTotal = totalOf(messages.map(({ price }) => price));
  const call = callAfter ? priceOf(1, await rateFor(businessId, "CALL_MINUTE")) : null;
  const callTotal = call ? call.price.times(messages.length) : totalOf([]);
  return { messages, stopped: people.length - messages.length, call, smsTotal, callTotal, total: smsTotal.plus(callTotal) };
}

export async function findMine(id: string, me: Customer) {
  const campaign = await prisma.campaign.findFirst({ where: { id, businessId: me.business.id } });
  if (!campaign) throw new AppError("NOT_FOUND");
  return campaign;
}

async function priceView(draft: Campaign, me: Customer): Promise<PriceView> {
  const { messages, stopped, total, callTotal } = await writeAll(draft);
  const parts = messages.map((message) => message.parts);
  const [{ balance }, fee] = await Promise.all([
    prisma.business.findUniqueOrThrow({ where: { id: me.business.id }, select: { balance: true } }),
    feeOf(me.business.id),
  ]);
  return {
    id: draft.id,
    startAt: draft.startAt,
    people: messages.length,
    stopped,
    minParts: parts.reduce((least, count) => Math.min(least, count), parts[0] ?? 0),
    maxParts: parts.reduce((most, count) => Math.max(most, count), 0),
    total: total.plus(fee.due).toFixed(2),
    callTotal: callTotal.toFixed(2),
    fee: fee.due.toFixed(2),
    balance: balance.toFixed(2),
    savedAt: draft.updatedAt,
  };
}

const findList = async (listId: string, me: Customer) => {
  const list = await prisma.contactList.findFirst({ where: { id: listId, businessId: me.business.id }, select: { name: true } });
  if (!list) throw new AppError("NOT_FOUND");
  return list;
};

/** The recording of a campaign. It may still wait for us while someone writes a draft, but not when the campaign starts. */
async function readCall(call: CampaignInput["call"], me: Customer) {
  if (!call) return { voiceId: null, callAfter: null };
  if (!callsAreOn) throw new AppError("CALLS_OFF");
  const voice = await prisma.voice.findFirst({ where: { id: call.voiceId, businessId: me.business.id }, select: { id: true } });
  if (!voice) throw new AppError("NOT_FOUND");
  return { voiceId: voice.id, callAfter: call.after };
}

/** The name a campaign goes out under. Null is our usual number. */
function readSender(asBrand: boolean, me: Customer) {
  if (!asBrand) return null;
  if (!me.business.senderName) throw new AppError("SENDER_NOT_ON");
  return me.business.senderName;
}

/** The name of a draft may have been turned off or changed since it was written. */
export function checkSender({ sender }: Campaign, me: Customer) {
  if (sender && sender !== me.business.senderName) throw new AppError("SENDER_NOT_ON");
}

/** What someone filled in, checked against what belongs to them */
async function readInput({ listId, text, asBrand, startAt, call }: CampaignInput, me: Customer) {
  requireAhead(startAt);
  const { name } = await findList(listId, me);
  return { listId, name, text, sender: readSender(asBrand, me), startAt, ...(await readCall(call, me)) };
}

/** Saves a new draft and says exactly what it would cost. */
async function create(input: CampaignInput, me: Customer) {
  await countTry(CAMPAIGN_LIMITS.save, me.business.id);
  return priceView(await prisma.campaign.create({ data: { businessId: me.business.id, userId: me.id, ...(await readInput(input, me)) } }), me);
}

/** Changes a draft. A campaign that has started stays as it is. */
async function change(id: string, input: CampaignInput, me: Customer) {
  await countTry(CAMPAIGN_LIMITS.save, me.business.id);
  const [draft] = await prisma.campaign.updateManyAndReturn({ where: { id, businessId: me.business.id, status: "DRAFT" }, data: await readInput(input, me) });
  if (!draft) throw new AppError("NOT_FOUND");
  return priceView(draft, me);
}

async function remove(id: string, me: Customer) {
  const { count } = await prisma.campaign.deleteMany({ where: { id, businessId: me.business.id, status: "DRAFT" } });
  if (count === 0) throw new AppError("NOT_FOUND");
}

/** What nobody may send. Texts we are not sure about are fine here, those wait for a Super Admin. */
export async function forbidWrong(texts: string[], me: Customer) {
  const who = { businessId: me.business.id, kind: "CAMPAIGN" as const, userId: me.id };
  await forbidHarm(texts, who);
  await forbidScam(texts, who);
}

/** Sends the draft to the customer's own phone, with the first person's name in it. It costs what any SMS costs. */
async function test(id: string, me: Customer) {
  const draft = await findMine(id, me);
  if (draft.status !== "DRAFT") throw new AppError("NOT_FOUND");
  checkSender(draft, me);
  await countTry(CAMPAIGN_LIMITS.test, me.business.id);
  const { listId } = draft;
  const first = listId ? await prisma.contact.findFirst({ where: { listId, list: { businessId: me.business.id } }, orderBy: { id: "asc" } }) : null;
  const { phone, name, text, linkCode } = writeFor({ phone: me.phone, name: first?.name ?? null }, draft.text, await smsRate(me.business.id));
  await forbidWrong([text], me);
  await sendOne({ businessId: me.business.id, phone, name, text, sender: draft.sender, linkCode });
}

export const DraftService = { create, change, remove, test };
