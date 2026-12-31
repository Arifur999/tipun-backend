import type { Limit } from "../../lib/throttle.js";

/** Counted per business. Stopping is never counted: that has to work at any moment. */
export const SAFETY_LIMITS = {
  change: { name: "safety:change", max: 30, minutes: 60 },
} satisfies Record<string, Limit>;
