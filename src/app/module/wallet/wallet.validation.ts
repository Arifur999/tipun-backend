import { z } from "zod";

export const MIN_RECHARGE = 100;
export const MAX_RECHARGE = 100_000;

const recharge = z.object({
  amount: z.number().int().min(MIN_RECHARGE).max(MAX_RECHARGE),
  method: z.enum(["BKASH", "NAGAD", "CARD", "BANK"]),
  /** The language of the page to come back to */
  language: z.enum(["bn", "en"]),
});

export const WalletValidation = {
  recharge,
  testResult: z.object({ state: z.enum(["PAID", "FAILED", "CANCELLED"]) }),
};

export type RechargeInput = z.output<typeof recharge>;
