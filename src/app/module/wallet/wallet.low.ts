import { isDaytime } from "../../lib/daytime.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import type { Customer } from "../auth/auth.interface.js";

const { lowBalance } = prisma.business.fields;

/** Null is never. Nothing is said about a balance that is low already, because whoever sets this is looking at it. */
const set = (amount: number | null, me: Customer) => prisma.business.update({ where: { id: me.business.id }, data: { lowBalance: amount, lowTold: true } });

/**
 * One SMS when a balance falls below what its owner chose, so their software does not stop without anybody knowing why.
 * The next one comes only after there was enough again. It waits for the morning.
 */
async function tell(now = new Date()) {
  await prisma.business.updateMany({ where: { lowTold: true, lowBalance: { not: null }, balance: { gte: lowBalance } }, data: { lowTold: false } });
  if (!isDaytime(now)) return;
  const low = { lowTold: false, suspendedAt: null, lowBalance: { not: null }, balance: { lt: lowBalance } };
  const businesses = await prisma.business.findMany({ where: low, select: { id: true }, take: 200 });
  for (const { id } of businesses) {
    const [told] = await prisma.business.updateManyAndReturn({ where: { id, ...low }, data: { lowTold: true }, select: { balance: true } });
    if (told) await tellOwner(id, "SMS about a low balance", (language) => smsText.lowBalance(language, told.balance.toFixed(2)));
  }
}

export const LowBalance = { set, tell };
