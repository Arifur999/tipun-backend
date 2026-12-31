import type { Limit } from "../../lib/throttle.js";

/** Counted per Super Admin. Stopping something is never counted: that has to work at any moment. */
export const ADMIN_LIMITS = {
  money: { name: "admin:money", max: 60, minutes: 60 },
  change: { name: "admin:change", max: 60, minutes: 60 },
} satisfies Record<string, Limit>;
