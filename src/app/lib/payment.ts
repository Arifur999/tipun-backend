import { env } from "../../config/env.js";
import { Prisma, type Recharge } from "../../generated/prisma/client.js";

/** What the payment company says about one payment. Only `check` decides, never what a browser brings back. */
export type PaymentResult = { state: "PENDING" | "FAILED" | "CANCELLED" } | { state: "PAID"; amount: Prisma.Decimal; supplierRef: string };

interface Supplier {
  /** Where the customer pays. `returnUrl` is our page for this recharge, where they come back to. */
  start: (recharge: Recharge, returnUrl: string) => Promise<{ payUrl: string }>;
  check: (recharge: Recharge) => Promise<PaymentResult>;
}

const testResults = new Map<string, PaymentResult>();

/** "test" is for development: our own page has the buttons "pay" and "cancel", and no money moves. */
const suppliers: Record<typeof env.PAYMENT_SUPPLIER, Supplier> = {
  test: {
    start: async (_recharge, returnUrl) => ({ payUrl: returnUrl }),
    check: async (recharge) => testResults.get(recharge.id) ?? { state: "PENDING" },
  },
};

export const payment: Supplier = {
  start: (recharge, returnUrl) => suppliers[env.PAYMENT_SUPPLIER].start(recharge, returnUrl),
  check: (recharge) => suppliers[env.PAYMENT_SUPPLIER].check(recharge),
};

export const isTestPayment = env.PAYMENT_SUPPLIER === "test";

/** Presses a button on the test page. */
export function setTestResult(recharge: Recharge, state: "PAID" | "FAILED" | "CANCELLED") {
  testResults.set(recharge.id, state === "PAID" ? { state, amount: recharge.amount, supplierRef: `test:${recharge.id}` } : { state });
}
