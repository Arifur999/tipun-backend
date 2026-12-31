import { z } from "zod";

const DAY = 24 * 60 * 60_000;
const MAX_TEXT = 600;

const campaign = z.object({
  listId: z.uuid(),
  text: z
    .string()
    .trim()
    .min(1)
    .max(MAX_TEXT)
    // Line breaks are fine in an SMS, other invisible signs are not
    .regex(/^[^\p{Cc}]*(\n[^\p{Cc}]*)*$/u),
  /** Empty means now */
  startAt: z.iso
    .datetime()
    .transform((time) => new Date(time))
    .refine((time) => time.getTime() < Date.now() + 60 * DAY)
    .nullable(),
});

export const CampaignValidation = {
  campaign,
  /** The most the customer agreed to pay, as the price page showed it */
  start: z.object({ maxCost: z.string().regex(/^\d{1,10}\.\d{2}$/) }),
  move: z.object({ to: z.enum(["PAUSED", "ACTIVE"]) }),
};

export type CampaignInput = z.output<typeof campaign>;
