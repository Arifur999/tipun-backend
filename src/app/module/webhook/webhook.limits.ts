import type { Limit } from "../../lib/throttle.js";

/** Counted per business */
export const WEBHOOK_LIMITS = {
  change: { name: "webhook:change", max: 30, minutes: 60 },
  test: { name: "webhook:test", max: 20, minutes: 10 },
  again: { name: "webhook:again", max: 30, minutes: 10 },
} satisfies Record<string, Limit>;
