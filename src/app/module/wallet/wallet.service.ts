import { env } from "../../../config/env.js";
import { plannedRate, usualRate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer } from "../auth/auth.interface.js";
import type { WalletEntryView, WalletView } from "./wallet.interface.js";
import { MAX_RECHARGE, MIN_RECHARGE } from "./wallet.validation.js";

async function get(me: Customer): Promise<WalletView> {
  const [{ balance, smsPrice }, sms, callMinute, planned] = await Promise.all([
    prisma.business.findUniqueOrThrow({ where: { id: me.business.id }, select: { balance: true, smsPrice: true } }),
    usualRate("SMS"),
    usualRate("CALL_MINUTE"),
    plannedRate("SMS"),
  ]);
  const smsNow = smsPrice ?? sms.sell;
  // Someone with a price of their own keeps it
  const next = smsPrice || !planned || planned.sell.equals(smsNow) ? null : { sms: planned.sell.toFixed(2), from: planned.startsAt };
  return {
    balance: balance.toFixed(2),
    prices: { sms: smsNow.toFixed(2), callMinute: callMinute.sell.toFixed(2) },
    nextPrice: next,
    minRecharge: MIN_RECHARGE,
    maxRecharge: MAX_RECHARGE,
    methods: ["BKASH", "NAGAD", "CARD", ...(env.BANK_ACCOUNT ? (["BANK"] as const) : [])],
  };
}

/** Every change of the balance, newest first. */
async function listEntries(me: Customer, { take, skip }: Paging) {
  const where = { businessId: me.business.id };
  const [rows, total] = await Promise.all([
    prisma.walletEntry.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.walletEntry.count({ where }),
  ]);
  const entries = rows.map(({ id, kind, amount, balanceAfter, createdAt }): WalletEntryView => ({
    id,
    kind,
    amount: amount.toFixed(2),
    balanceAfter: balanceAfter.toFixed(2),
    createdAt,
  }));
  return { entries, total };
}

export const WalletService = { get, listEntries };
