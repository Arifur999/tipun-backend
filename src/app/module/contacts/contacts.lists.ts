import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { normalizePhone } from "../../utils/phone.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import type { ListView, SavedList } from "./contacts.interface.js";
import { CONTACT_LIMITS } from "./contacts.limits.js";
import { MAX_STORED, type ListInput } from "./contacts.validation.js";

const shown = { id: true, name: true, createdAt: true, _count: { select: { people: true } } } as const;
const viewOf = ({ _count, ...list }: { id: string; name: string; createdAt: Date; _count: { people: number } }): ListView => ({
  ...list,
  people: _count.people,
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

/** Saves an uploaded list. Wrong and repeated numbers are left out and counted. */
async function save({ name, people }: ListInput, me: Customer, visitor: Visitor): Promise<SavedList> {
  const businessId = me.business.id;
  await countTry(CONTACT_LIMITS.saveList, businessId);
  const { unique, wrong, repeated } = sortOut(people);
  if (unique.length === 0) throw new AppError("VALIDATION_FAILED");
  const stored = await prisma.contact.count({ where: { list: { businessId } } });
  if (stored + unique.length > MAX_STORED) throw new AppError("LISTS_FULL");

  const id = await prisma.$transaction(async (tx) => {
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
