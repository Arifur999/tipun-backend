import type { Limit } from "../../lib/throttle.js";
import type { Caller } from "../../middleware/checkKey.js";

/** For the software of customers */
export const API_LIMITS = {
  /** Every request of one customer */
  requests: { name: "api:requests", max: 600, minutes: 1 },
  /** Codes to one phone, counted per customer. Otherwise anyone could use a customer's login form to bother someone and run up the bill. */
  codes: { name: "api:codes", max: 5, minutes: 10 },
  codesPerDay: { name: "api:codes-day", max: 20, minutes: 24 * 60 },
  /** Calls to one phone, counted per customer. More than that is nagging. */
  callsPerDay: { name: "api:calls-day", max: 10, minutes: 24 * 60 },
} satisfies Record<string, Limit>;

/** Test keys count for themselves. They work from anywhere, so a lost one must not stop the real SMS of a customer. */
export const countedAs = ({ business, isTest }: Pick<Caller, "business" | "isTest">) => `${isTest ? "test" : "live"}:${business.id}`;
