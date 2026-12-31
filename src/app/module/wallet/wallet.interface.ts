import type { PaymentMethod, RechargeStatus, WalletEntryKind } from "../../../generated/prisma/client.js";

/** Taka travels as text with both paisa digits, such as "1000.00", because numbers in JSON can lose a paisa. */
type Taka = string;

export interface WalletView {
  balance: Taka;
  /** What one SMS and one minute of calling cost */
  prices: { sms: Taka; callMinute: Taka };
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
  createdAt: Date;
  settledAt: Date | null;
}

export interface RechargeDetail extends RechargeView {
  /** Where to send the money. Only for a bank transfer that has not arrived yet. */
  bankAccount: string | null;
  /** What arrived, when that is not the amount of this recharge. We look at it before adding anything. */
  paidAmount: Taka | null;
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
