import AppError from "../../errorHelpers/AppError.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { toEnglishDigits } from "../../utils/phone.js";
import type { Customer } from "../auth/auth.interface.js";
import type { PersonView } from "./contacts.interface.js";
import { CONTACT_LIMITS } from "./contacts.limits.js";
import { ListService } from "./contacts.lists.js";
import { MAX_PEOPLE, MAX_STORED, type PersonInput } from "./contacts.validation.js";

/** Digits look for a number, anything else for a name. */
function matching(find: string) {
  if (!find) return {};
  const digits = toEnglishDigits(find).replace(/[\s()+-]/g, "");
  if (/^\d+$/.test(digits)) return { phone: { contains: digits } };
  // The database reads % and _ as "anything" unless they are marked
  return { name: { contains: find.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const } };
}

/** The people in one list, in the order they were in the file. */
async function all(listId: string, find: string, me: Customer, { take, skip }: Paging) {
  await ListService.get(listId, me);
  const where = { listId, ...matching(find) };
  const [rows, total] = await Promise.all([
    prisma.contact.findMany({ where, select: { id: true, name: true, phone: true }, orderBy: { id: "asc" }, take, skip }),
    prisma.contact.count({ where }),
  ]);
  const stopped = await prisma.stoppedNumber.findMany({
    where: { businessId: me.business.id, phone: { in: rows.map((row) => row.phone) } },
    select: { phone: true },
  });
  const quiet = new Set(stopped.map((row) => row.phone));
  return { people: rows.map((row): PersonView => ({ ...row, stopped: quiet.has(row.phone) })), total };
}

async function add(listId: string, person: PersonInput, me: Customer) {
  await countTry(CONTACT_LIMITS.change, me.business.id);
  const list = await ListService.get(listId, me);
  const stored = await prisma.contact.count({ where: { list: { businessId: me.business.id } } });
  if (list.people >= MAX_PEOPLE || stored >= MAX_STORED) throw new AppError("LISTS_FULL");
  // The same number twice breaks the unique rule of the table and comes back as ALREADY_EXISTS
  await prisma.contact.create({ data: { listId, ...person } });
}

async function remove(listId: string, id: string, me: Customer) {
  await countTry(CONTACT_LIMITS.change, me.business.id);
  const { count } = await prisma.contact.deleteMany({ where: { id, listId, list: { businessId: me.business.id } } });
  if (count === 0) throw new AppError("NOT_FOUND");
}

export const PeopleService = { all, add, remove };
