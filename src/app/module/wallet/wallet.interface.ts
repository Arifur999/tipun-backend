import type { PaidService, PaymentMethod, PayoutStatus, RechargeStatus, WalletEntryKind } from "../../../generated/prisma/client.js";

/** Taka travels as text with both paisa digits, such as "1000.00", because numbers in JSON can lose a paisa. */
type Taka = string;

export interface ServicePrice {
  now: Taka;
  /** One that starts later */
  next: { price: Taka; from: Date } | null;
}

export interface WalletView {
  balance: Taka;
  /** Below this the owner gets an SMS. Null is never. */
  lowBalance: Taka | null;
  /** How much of it the customer can have back */
  refundable: Taka;
  /** What they asked back already and did not get yet */
  onTheWayBack: Taka | null;
  /** What one SMS part and one minute of calling cost this customer */
  prices: Record<PaidService, ServicePrice>;
  /** What we agreed on for every month in which they send something. Once it is taken for this month, the next one comes with the first SMS or call of the next. */
  monthFee: { amount: Taka; taken: boolean } | null;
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
  /** When a bank transfer that did not arrive is cancelled by itself */
  waitsUntil: Date | null;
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

export interface PayoutView {
  id: string;
  code: string;
  amount: Taka;
  status: PayoutStatus;
  /** What the payment company took for it. Null until it is sent. */
  fee: Taka | null;
  /** The number of our payment to the customer */
  reference: string | null;
  /** Why it was not sent */
  reason: string | null;
  createdAt: Date;
  settledAt: Date | null;
}

/** A payment the money came in with */
export interface CameInView {
  code: string;
  method: PaymentMethod;
  amount: Taka;
  supplierRef: string | null;
  settledAt: Date | null;
}

/** A payout a Super Admin has to send */
export interface PayoutReviewView extends PayoutView {
  business: { id: string; name: string };
  /** The owner's number, to talk about a fee before it is sent */
  phone: string;
  askedByUs: boolean;
  /** Only while it waits */
  cameIn: CameInView[];
}

/** A recharge a Super Admin has to look at */
export interface RechargeReviewView extends RechargeView {
  business: { id: string; name: string };
  /** The payment company's or the bank's own number for it */
  supplierRef: string | null;
}
