import type { Language, Prisma } from "../../../generated/prisma/client.js";
import { isDaytime } from "../../lib/daytime.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import { logger } from "../../shared/logger.js";
import type { Customer } from "../auth/auth.interface.js";
import { nowEnough } from "./wallet.money.js";

const { lowBalance } = prisma.business.fields;

/** Null is never. Nothing is said about a balance that is low already, because whoever sets this is looking at it. */
const set = (amount: number | null, { business: { id } }: Customer) =>
  prisma.$transaction(async (tx) => {
    await tx.business.update({ where: { id }, data: { lowBalance: amount, lowTold: true } });
    await nowEnough(tx, id);
  });

async function tellOne(id: string, low: Prisma.BusinessWhereInput) {
  const [told] = await prisma.business.updateManyAndReturn({ where: { id, ...low }, data: { lowTold: true }, select: { balance: true } });
  if (!told) return;
  const write = (language: Language) => smsText.lowBalance(language, told.balance.toFixed(2));
  const again = () => prisma.business.update({ where: { id }, data: { lowTold: false } });
  await tellOwner(id, "SMS about a low balance", write, again).catch(async (error: unknown) => {
    await again();
    throw error;
  });
}

/**
 * One SMS when a balance falls below what its owner chose, so their software does not stop without anybody knowing why.
 * The next one comes only after there was enough again, see `nowEnough`. It waits for the morning, and for a supplier that is busy.
 */
async function tell(now = new Date()) {
  if (!isDaytime(now)) return;
  const low = { lowTold: false, suspendedAt: null, lowBalance: { not: null }, balance: { lt: lowBalance } };
  const businesses = await prisma.business.findMany({ where: low, select: { id: true }, take: 200 });
  // One that goes wrong does not keep the others from hearing it
  for (const { id } of businesses) await tellOne(id, low).catch((error: unknown) => logger.error(`Could not tell ${id} about a low balance`, error));
}

export const LowBalance = { set, tell };
