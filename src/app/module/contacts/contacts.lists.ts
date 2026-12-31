import type { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { normalizePhone } from "../../utils/phone.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import type { ListView, SavedList } from "./contacts.interface.js";
import { CONTACT_LIMITS } from "./contacts.limits.js";
import { MAX_STORED, type ListInput } from "./contacts.validation.js";

const shown = {
  id: true,
  name: true,
  createdAt: true,
  _count: { select: { people: true } },
  campaigns: { where: { status: { not: "DRAFT" } }, select: { startAt: true }, orderBy: { startAt: "desc" }, take: 1 },
} satisfies Prisma.ContactListSelect;

const viewOf = ({ _count, campaigns, ...list }: Prisma.ContactListGetPayload<{ select: typeof shown }>): ListView => ({
  ...list,
  people: _count.people,
  usedAt: campaigns[0]?.startAt ?? null,
});

/** Each number once, with the first name that came with it. */
function sortOut(people: ListInput["people"]) {
  const names = new Map<string, string | null>();
  let wrong = 0;
  let repeated = 0;
  for (const person of people) {
    const phone = normalizePhone(person.phone);
    if (!phone) wrong++;
    else {
      if (names.has(phone)) repeated++;
      names.set(phone, names.get(phone) ?? person.name);
    }
  }
  return { unique: [...names].map(([phone, name]) => ({ phone, name })), wrong, repeated };
}

/** Checks that this many more people fit. It holds the business until the end of the transaction, so uploads at the same moment wait for each other. */
export async function makeRoom(tx: Tx, businessId: string, more: number) {
  await tx.$queryRaw`SELECT id FROM businesses WHERE id = ${businessId}::uuid FOR NO KEY UPDATE`;
  if ((await tx.contact.count({ where: { list: { businessId } } })) + more > MAX_STORED) throw new AppError("LISTS_FULL");
}

/** Saves an uploaded list. Wrong and repeated numbers are left out and counted. */
async function save({ name, people }: ListInput, me: Customer, visitor: Visitor): Promise<SavedList> {
  const businessId = me.business.id;
  await countTry(CONTACT_LIMITS.saveList, businessId);
  const { unique, wrong, repeated } = sortOut(people);
  if (unique.length === 0) throw new AppError("VALIDATION_FAILED");

  const id = await prisma.$transaction(async (tx) => {
    await makeRoom(tx, businessId, unique.length);
    const list = await tx.contactList.create({ data: { businessId, name, people: { createMany: { data: unique } } }, select: { id: true } });
    await logActivity({ action: "list.saved", userId: me.id, businessId, visitor }, tx);
    return list.id;
  });
  return { id, people: unique.length, repeated, wrong };
}

/** The customer's lists, newest first. */
async function all(me: Customer, { take, skip }: Paging) {
  const where = { businessId: me.business.id };
  const [rows, total] = await Promise.all([
    prisma.contactList.findMany({ where, select: shown, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.contactList.count({ where }),
  ]);
  return { lists: rows.map(viewOf), total };
}

async function get(id: string, me: Customer): Promise<ListView> {
  const list = await prisma.contactList.findFirst({ where: { id, businessId: me.business.id }, select: shown });
  if (!list) throw new AppError("NOT_FOUND");
  return viewOf(list);
}

/** The people in it are gone with it. */
async function remove(id: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.contactList.deleteMany({ where: { id, businessId } });
    if (count === 0) throw new AppError("NOT_FOUND");
    await logActivity({ action: "list.deleted", userId: me.id, businessId, visitor }, tx);
  });
}

export const ListService = { save, all, get, remove };
