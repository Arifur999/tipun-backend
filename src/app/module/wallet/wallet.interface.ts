import type { PaidService, PaymentMethod, RechargeStatus, WalletEntryKind } from "../../../generated/prisma/client.js";

/** Taka travels as text with both paisa digits, such as "1000.00", because numbers in JSON can lose a paisa. */
type Taka = string;

export interface ServicePrice {
  now: Taka;
  /** One that starts later */
  next: { price: Taka; from: Date } | null;
}

export interface WalletView {
  balance: Taka;
  /** What one SMS part and one minute of calling cost this customer */
  prices: Record<PaidService, ServicePrice>;
  minRecharge: number;
  maxRecharge: number;
  /** The ways to pay that work right now */
  methods: PaymentMethod[];
}

export interface RechargeView {
  id: string;
  code: string;
  amount: Taka;
  method: PaymentMethod;
  status: RechargeStatus;
  /** What really arrived, when that is not `amount`. While it is unpaid we still have to look at it, once it is paid this is what was added. */
  paidAmount: Taka | null;
  createdAt: Date;
  settledAt: Date | null;
}

export interface RechargeDetail extends RechargeView {
  /** Where to send the money. Only for a bank transfer that has not arrived yet. */
  bankAccount: string | null;
  /** True when the page itself shows "pay" and "cancel", because no payment company is connected */
  testPayment: boolean;
}

export interface WalletEntryView {
  id: string;
  kind: WalletEntryKind;
  amount: Taka;
  balanceAfter: Taka;
  createdAt: Date;
}

/** A recharge a Super Admin has to look at */
export interface RechargeReviewView extends RechargeView {
  business: { id: string; name: string };
  /** The payment company's or the bank's own number for it */
  supplierRef: string | null;
}
