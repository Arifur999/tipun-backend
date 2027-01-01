import type { Limit } from "../../lib/throttle.js";

/** Counted per business, and `accept` per Super Admin */
export const WALLET_LIMITS = {
  startRecharge: { name: "recharge:start", max: 20, minutes: 60 },
  checkRecharge: { name: "recharge:check", max: 60, minutes: 10 },
  payout: { name: "payout:ask", max: 10, minutes: 60 },
  accept: { name: "recharge:accept", max: 60, minutes: 60 },
} satisfies Record<string, Limit>;
