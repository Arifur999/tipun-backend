import type { Limit } from "../../lib/throttle.js";

/** Counted per business */
export const CONTACT_LIMITS = {
  saveList: { name: "contacts:save-list", max: 30, minutes: 60 },
  change: { name: "contacts:change", max: 300, minutes: 60 },
} satisfies Record<string, Limit>;
