import type { Limit } from "../../lib/throttle.js";

/** Counted per business. Somebody reads every one of these, so a few a day are enough. */
export const AREA_LIMITS = {
  ask: { name: "area:ask", max: 10, minutes: 24 * 60 },
  accept: { name: "area:accept", max: 30, minutes: 60 },
} satisfies Record<string, Limit>;
