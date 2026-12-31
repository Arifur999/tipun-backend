import type { Limit } from "../../lib/throttle.js";

/** Counted per business */
export const CAMPAIGN_LIMITS = {
  save: { name: "campaign:save", max: 200, minutes: 60 },
  start: { name: "campaign:start", max: 30, minutes: 60 },
  test: { name: "campaign:test", max: 10, minutes: 60 },
} satisfies Record<string, Limit>;
