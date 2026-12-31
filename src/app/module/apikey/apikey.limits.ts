import type { Limit } from "../../lib/throttle.js";

export const MAX_KEYS = 100;

/** Counted per business */
export const KEY_LIMITS = {
  create: { name: "key:create", max: 20, minutes: 60 },
  change: { name: "key:change", max: 100, minutes: 60 },
} satisfies Record<string, Limit>;
