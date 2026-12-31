import type { Limit } from "../../lib/throttle.js";

/** Counted per person */
export const ACCOUNT_LIMITS = {
  /** The password that is asked again before something important changes. Someone with an open browser must not be able to guess it. */
  password: { name: "account:password", max: 5, minutes: 15 },
  /** Codes from the app, for the same reason */
  code: { name: "account:code", max: 5, minutes: 15 },
} satisfies Record<string, Limit>;
