import { z } from "zod";
import { password } from "../account/account.validation.js";

const title = z
  .string()
  .trim()
  .min(3)
  .max(100)
  .regex(/^\P{Cc}*$/u);
/** Lines may be broken, anything else nobody sees stays out */
const text = z
  .string()
  .trim()
  .transform((value) => value.replace(/\r\n?/g, "\n"))
  .pipe(
    z
      .string()
      .min(3)
      .max(1000)
      .regex(/^(?:\P{Cc}|\n)*$/u),
  );
const words = z.object({ title, text });

export const NewsValidation = {
  add: z.object({
    /** Made by the form, so pressing the button twice makes one */
    id: z.uuid(),
    bn: words,
    en: words.nullable(),
    endsAt: z.iso
      .datetime()
      .transform((value) => new Date(value))
      .refine((value) => value > new Date(), "Must be later than now")
      .nullable(),
    byMail: z.boolean(),
    password,
  }),
};

export type NewsInput = z.output<typeof NewsValidation.add>;
