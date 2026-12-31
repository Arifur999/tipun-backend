import type { Limit } from "../../lib/throttle.js";

/** Counted per business */
export const WALLET_LIMITS = {
  startRecharge: { name: "recharge:start", max: 20, minutes: 60 },
  checkRecharge: { name: "recharge:check", max: 60, minutes: 10 },
} satisfies Record<string, Limit>;
