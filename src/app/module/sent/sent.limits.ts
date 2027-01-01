import type { Limit } from "../../lib/throttle.js";

/** Counted per Super Admin */
export const SENT_LIMITS = {
  lookUp: { name: "sent:number", max: 120, minutes: 60 },
} satisfies Record<string, Limit>;
