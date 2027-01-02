import { z } from "zod";
import { smsText } from "../sms/sms.validation.js";

const DAY = 24 * 60 * 60_000;

const campaign = z.object({
  listId: z.uuid(),
  text: smsText,
  /** Under the name of the business, when we have turned that on for them */
  asBrand: z.boolean().default(false),
  /** Empty means now */
  startAt: z.iso
    .datetime()
    .transform((time) => new Date(time))
    .refine((time) => time.getTime() < Date.now() + 60 * DAY)
    .nullable(),
  /** A call to everyone who has not answered the SMS after so many hours */
  call: z
    .object({ voiceId: z.uuid(), after: z.union([z.literal(1), z.literal(2), z.literal(4)]) })
    .nullable()
    .default(null),
});

const taka = z.string().regex(/^\d{1,10}\.\d{2}$/);

export const CampaignValidation = {
  campaign,
  /** The most the customer agreed to pay, as the price page showed it, and how much of that was the monthly fee */
  start: z.object({
    maxCost: taka,
    fee: taka.default("0.00"),
    /** `savedAt` of the price they saw */
    savedAt: z.iso
      .datetime()
      .transform((time) => new Date(time))
      .optional(),
  }),
  move: z.object({ to: z.enum(["PAUSED", "ACTIVE"]) }),
};

export type StartInput = z.output<typeof CampaignValidation.start>;
export type CampaignInput = z.output<typeof campaign>;
