import { env } from "../../../config/env.js";
import type { PaidService, Prisma } from "../../../generated/prisma/client.js";
import { plannedRate, usualRate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer } from "../auth/auth.interface.js";
import { feeOf } from "./wallet.fee.js";
import type { ServicePrice, WalletEntryView, WalletView } from "./wallet.interface.js";
import { refundable } from "./wallet.payout.js";
import { MAX_RECHARGE, MIN_RECHARGE } from "./wallet.validation.js";

/** What a service costs this customer. Someone with a price of their own keeps it when the usual one changes. */
async function priceOf(service: PaidService, own: Prisma.Decimal | null): Promise<ServicePrice> {
  const [usual, planned] = await Promise.all([usualRate(service), plannedRate(service)]);
  const next = own || !planned || planned.sell.equals(usual.sell) ? null : { price: planned.sell.toFixed(2), from: planned.startsAt };
  return { now: (own ?? usual.sell).toFixed(2), next };
}

async function get(me: Customer): Promise<WalletView> {
  const { balance, lowBalance, ...own } = await prisma.business.findUniqueOrThrow({
    where: { id: me.business.id },
    select: { balance: true, lowBalance: true, smsPrice: true, brandPrice: true, callPrice: true },
  });
  const [canGoBack, payout, { monthFee, due }, SMS, BRAND_SMS, CALL_MINUTE] = await Promise.all([
    refundable(me.business.id),
    prisma.payout.findFirst({ where: { businessId: me.business.id, status: "WAITING" }, select: { amount: true } }),
    feeOf(me.business.id),
    priceOf("SMS", own.smsPrice),
    priceOf("BRAND_SMS", own.brandPrice),
    priceOf("CALL_MINUTE", own.callPrice),
  ]);
  return {
    balance: balance.toFixed(2),
    lowBalance: lowBalance?.toFixed(2) ?? null,
    refundable: canGoBack.toFixed(2),
    onTheWayBack: payout?.amount.toFixed(2) ?? null,
    prices: { SMS, BRAND_SMS, CALL_MINUTE },
    monthFee: monthFee && { amount: monthFee.toFixed(2), taken: due.isZero() },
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
