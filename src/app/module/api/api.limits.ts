import type { Limit } from "../../lib/throttle.js";

/** For the software of customers */
export const API_LIMITS = {
  /** Every request of one customer */
  requests: { name: "api:requests", max: 600, minutes: 1 },
  /** Codes to one phone, counted per customer. Otherwise anyone could use a customer's login form to bother someone and run up the bill. */
  codes: { name: "api:codes", max: 5, minutes: 10 },
  codesPerDay: { name: "api:codes-day", max: 20, minutes: 24 * 60 },
} satisfies Record<string, Limit>;
