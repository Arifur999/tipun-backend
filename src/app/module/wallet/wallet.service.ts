import { env } from "../../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { RATES } from "../../lib/rates.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer } from "../auth/auth.interface.js";
import type { WalletEntryView, WalletView } from "./wallet.interface.js";
import { MAX_RECHARGE, MIN_RECHARGE } from "./wallet.validation.js";

async function get(me: Customer): Promise<WalletView> {
  const { balance } = await prisma.business.findUniqueOrThrow({ where: { id: me.business.id }, select: { balance: true } });
  return {
    balance: balance.toFixed(2),
    prices: { sms: RATES.sms.toFixed(2), callMinute: RATES.callMinute.toFixed(2) },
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
