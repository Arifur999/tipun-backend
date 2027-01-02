import { z } from "zod";
import { password } from "../account/account.validation.js";
import { businessName, email, phone } from "../auth/auth.validation.js";
import { RULES } from "../campaign/campaign.rules.js";
import { senderName } from "../kyc/kyc.validation.js";
import { bankRef, MAX_RECHARGE, taka, WalletValidation } from "../wallet/wallet.validation.js";

/** Goes to the customer by SMS, or into our own list */
const reason = z
  .string()
  .trim()
  .min(3)
  .max(200)
  .regex(/^\P{Cc}*$/u);

const seenAt = z.iso.datetime().transform((value) => new Date(value));

/** By hand only small amounts, so a stolen login or a zero too many does little harm. More comes in as a recharge. */
export const MAX_BY_HAND = 10_000;

/** A price of zero would let someone send for free */
const price = taka(2).refine((sell) => Number(sell) > 0, "Must be more than zero");

const rate = z
  .object({ sell: price, buy: taka(4) })
  .refine(({ sell, buy }) => Number(sell) >= Number(buy), { path: ["sell"], message: "Must not be lower than what we pay" });

export const AdminValidation = {
  password: z.object({ password }),
  reason: z.object({ reason }),
  /** Harmful puts the customer in the list of accounts to watch, and the SMS about it is a warning */
  refuse: z.object({ reason, harmful: z.boolean().default(false) }),
  forgetLink: z.object({ link: z.string().min(1).max(2000) }),
  /** What was on the screen, so a try that came in meanwhile stays open */
  fine: z.object({ seenAt, password }),
  warn: z.object({ seenAt, reason, password }),
  /** The time says which papers the admin looked at */
  approvePapers: z.object({ submittedAt: seenAt, password }),
  sendBackPapers: z.object({ submittedAt: seenAt, reason }),
  acceptRecharge: z.object({
    /** Only for a bank transfer: what the bank statement says */
    bank: z
      .object({
        amount: taka(2).refine((amount) => Number(amount) > 0 && Number(amount) <= MAX_RECHARGE),
        reference: z
          .string()
          .trim()
          .min(4)
          .max(60)
          .regex(/^[\w\-./ ]+$/)
          .refine((reference) => bankRef(reference).length >= 4),
      })
      .nullable(),
    password,
  }),
  payout: WalletValidation.payout,
  /** How the money really went back */
  sendPayout: z.object({
    fee: taka(2),
    reference: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .regex(/^[\w\-./ ]+$/),
    password,
  }),
  closeAccount: z.object({ reason, password }),
  /** The reason says how we made sure that it is really them */
  phone: z.object({ phone, reason, password }),
  email: z.object({ email, reason, password }),
  name: z.object({ name: businessName, password }),
  changeBalance: z.object({
    /** Made by the form, so pressing the button twice adds the money once */
    id: z.uuid(),
    way: z.enum(["ADD", "TAKE"]),
    amount: taka(2).refine((amount) => Number(amount) > 0 && Number(amount) <= MAX_BY_HAND),
    reason,
    password,
  }),
  /** Null goes back to the usual price, and is no monthly fee */
  ownPrices: z.object({ SMS: price.nullable(), BRAND_SMS: price.nullable(), CALL_MINUTE: price.nullable(), monthFee: price.nullable(), password }),
  prices: z.object({ SMS: rate, BRAND_SMS: rate, CALL_MINUTE: rate, password }),
  /** What an order by area would cost the customer, and what the supplier takes from us for it */
  areaOffer: z
    .object({ people: z.int().min(1).max(1_000_000), total: taka(2), cost: taka(2), note: reason.nullable(), password })
    .refine(({ total, cost }) => Number(total) > 0 && Number(total) >= Number(cost), { path: ["total"], message: "Must not be lower than what we pay" }),
  areaFinish: z.object({ reached: z.int().min(0).max(1_000_000), password }),
  /** Null takes the name away */
  sender: z.object({ senderName, password }),
  rules: z.object({ off: z.array(z.enum(RULES)).max(RULES.length), password }),
};

export type SendPayoutInput = z.output<typeof AdminValidation.sendPayout>;
export type EmailInput = z.output<typeof AdminValidation.email>;
export type PhoneInput = z.output<typeof AdminValidation.phone>;
export type NameInput = z.output<typeof AdminValidation.name>;
export type CloseInput = z.output<typeof AdminValidation.closeAccount>;
export type BalanceInput = z.output<typeof AdminValidation.changeBalance>;
export type OwnPricesInput = z.output<typeof AdminValidation.ownPrices>;
export type SenderInput = z.output<typeof AdminValidation.sender>;
export type AreaOfferInput = z.output<typeof AdminValidation.areaOffer>;
export type AreaFinishInput = z.output<typeof AdminValidation.areaFinish>;
export type PricesInput = z.output<typeof AdminValidation.prices>;
