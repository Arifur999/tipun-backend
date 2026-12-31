import { randomInt } from "node:crypto";
import { env } from "../../../config/env.js";
import type { Campaign } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { callsAreOn } from "../../lib/call.js";
import { callRate, smsRate, type Rate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Customer } from "../auth/auth.interface.js";
import { priceOf, sendOne, totalOf } from "../sms/sms.send.js";
import { countParts, fillIn, hasLink } from "../sms/sms.text.js";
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

/** Every SMS a draft would send right now, without the people who asked to stop, and what a call to each of them would cost. */
export async function writeAll({ listId, text, businessId, callAfter }: Pick<Campaign, "listId" | "text" | "businessId" | "callAfter">) {
  // A list that was deleted in the meantime has nobody in it
  const people = listId
    ? await prisma.contact.findMany({ where: { list: { id: listId, businessId } }, select: { name: true, phone: true }, orderBy: { id: "asc" } })
    : [];
  const stopped = await prisma.stoppedNumber.findMany({ where: { businessId }, select: { phone: true } });
  const quiet = new Set(stopped.map(({ phone }) => phone));
  const rate = await smsRate(businessId);
  const messages = people.filter(({ phone }) => !quiet.has(phone)).map((person) => writeFor(person, text, rate));
  const smsTotal = totalOf(messages.map(({ price }) => price));
  const call = callAfter ? priceOf(1, await callRate()) : null;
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
  const { balance } = await prisma.business.findUniqueOrThrow({ where: { id: me.business.id }, select: { balance: true } });
  return {
    id: draft.id,
    people: messages.length,
    stopped,
    minParts: parts.reduce((least, count) => Math.min(least, count), parts[0] ?? 0),
    maxParts: parts.reduce((most, count) => Math.max(most, count), 0),
    total: total.toFixed(2),
    callTotal: callTotal.toFixed(2),
    balance: balance.toFixed(2),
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

/** Saves a new draft and says exactly what it would cost. */
async function create({ listId, text, startAt, call }: CampaignInput, me: Customer) {
  await countTry(CAMPAIGN_LIMITS.save, me.business.id);
  const [{ name }, calling] = [await findList(listId, me), await readCall(call, me)];
  return priceView(await prisma.campaign.create({ data: { businessId: me.business.id, userId: me.id, listId, name, text, startAt, ...calling } }), me);
}

/** Changes a draft. A campaign that has started stays as it is. */
async function change(id: string, { listId, text, startAt, call }: CampaignInput, me: Customer) {
  await countTry(CAMPAIGN_LIMITS.save, me.business.id);
  const [{ name }, calling] = [await findList(listId, me), await readCall(call, me)];
  const [draft] = await prisma.campaign.updateManyAndReturn({
    where: { id, businessId: me.business.id, status: "DRAFT" },
    data: { listId, name, text, startAt, ...calling },
  });
  if (!draft) throw new AppError("NOT_FOUND");
  return priceView(draft, me);
}

async function remove(id: string, me: Customer) {
  const { count } = await prisma.campaign.deleteMany({ where: { id, businessId: me.business.id, status: "DRAFT" } });
  if (count === 0) throw new AppError("NOT_FOUND");
}

/** Sends the draft to the customer's own phone, with the first person's name in it. It costs what any SMS costs. */
async function test(id: string, me: Customer) {
  const draft = await findMine(id, me);
  if (draft.status !== "DRAFT") throw new AppError("NOT_FOUND");
  await countTry(CAMPAIGN_LIMITS.test, me.business.id);
  const first = await prisma.contact.findFirst({ where: { list: { id: draft.listId ?? undefined, businessId: me.business.id } }, orderBy: { id: "asc" } });
  const { phone, name, text, linkCode } = writeFor({ phone: me.phone, name: first?.name ?? null }, draft.text, await smsRate(me.business.id));
  await sendOne({ businessId: me.business.id, phone, name, text, linkCode });
}

export const DraftService = { create, change, remove, test };
