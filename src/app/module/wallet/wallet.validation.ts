import { z } from "zod";
import { toEnglishDigits } from "../../utils/phone.js";
import { password } from "../account/account.validation.js";

export const MIN_RECHARGE = 100;
export const MAX_RECHARGE = 100_000;

/** Taka as text, because 0.1 + 0.2 is not 0.3 in a JSON number */
export const taka = (digitsAfter: number) =>
  z
    .string()
    .trim()
    .max(20)
    .transform(toEnglishDigits)
    .pipe(z.string().regex(new RegExp(`^\\d{1,7}(\\.\\d{1,${digitsAfter}})?$`), "Must be an amount in taka"));

/** The bank's number of a payment, the same however someone writes its spaces, dashes and capitals */
export const bankRef = (reference: string) => reference.toLowerCase().replace(/[^a-z0-9]/g, "");

const recharge = z.object({
  amount: z.number().int().min(MIN_RECHARGE).max(MAX_RECHARGE),
  method: z.enum(["BKASH", "NAGAD", "CARD", "BANK"]),
  /** The language of the page to come back to */
  language: z.enum(["bn", "en"]),
});

/** Money a customer wants back */
const payout = z.object({ amount: taka(2).refine((amount) => Number(amount) > 0, "Must be more than zero"), password });

export const WalletValidation = {
  recharge,
  payout,
  /** Whole taka. Null is no SMS. */
  lowBalance: z.object({ amount: z.int().min(1).max(MAX_RECHARGE).nullable() }),
  testResult: z.object({ state: z.enum(["PAID", "FAILED", "CANCELLED"]) }),
};

export type RechargeInput = z.output<typeof recharge>;
export type PayoutInput = z.output<typeof payout>;
