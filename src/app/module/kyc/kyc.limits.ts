import type { Limit } from "../../lib/throttle.js";

/** Counted per business, and `look` per Super Admin */
export const KYC_LIMITS = {
  upload: { name: "kyc:upload", max: 60, minutes: 60 },
  submit: { name: "kyc:submit", max: 10, minutes: 24 * 60 },
  look: { name: "kyc:look", max: 200, minutes: 60 },
} satisfies Record<string, Limit>;

/** The website makes photos smaller before it sends them, so this is plenty. */
export const MAX_FILE = "2.5mb";
