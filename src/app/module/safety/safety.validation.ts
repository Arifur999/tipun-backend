import { z } from "zod";
import { password } from "../account/account.validation.js";

export const SafetyValidation = {
  allow: z.object({ password }),
  /** Whole taka. Null is no limit. */
  limit: z.object({ dailyLimit: z.int().min(1).max(10_000_000).nullable(), password }),
};

export type LimitInput = z.output<typeof SafetyValidation.limit>;
