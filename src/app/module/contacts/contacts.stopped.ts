import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import type { StoppedView } from "./contacts.interface.js";
import { CONTACT_LIMITS } from "./contacts.limits.js";

/** The people who do not want anything from this customer any more, newest first. */
async function all(me: Customer, { take, skip }: Paging) {
  const where = { businessId: me.business.id };
  const [numbers, total] = await Promise.all([
    prisma.stoppedNumber.findMany({
      where,
      select: { id: true, phone: true, byThemself: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      skip,
    }) satisfies Promise<StoppedView[]>,
    prisma.stoppedNumber.count({ where }),
  ]);
  return { numbers, total };
}

/** Adding the same number again changes nothing, so it is no mistake either. */
async function add(phone: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await countTry(CONTACT_LIMITS.change, businessId);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.stoppedNumber.createMany({ data: { businessId, phone }, skipDuplicates: true });
    if (count > 0) await logActivity({ action: "number.stopped", userId: me.id, businessId, visitor }, tx);
  });
}

/** Takes off a number the customer added by hand. Someone who pressed "stop" stays on the list. */
async function remove(id: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await countTry(CONTACT_LIMITS.change, businessId);
  await prisma.$transaction(async (tx) => {
    const number = await tx.stoppedNumber.findFirst({ where: { id, businessId } });
    if (!number) throw new AppError("NOT_FOUND");
    if (number.byThemself) throw new AppError("NOT_ALLOWED");
    await tx.stoppedNumber.deleteMany({ where: { id, byThemself: false } });
    await logActivity({ action: "number.allowed", userId: me.id, businessId, visitor }, tx);
  });
}

export const StoppedService = { all, add, remove };
