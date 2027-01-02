import { z } from "zod";
import { normalizePhone } from "../../utils/phone.js";
import { visible } from "../../utils/visible.js";

export const MAX_PEOPLE = 10_000;
/** In all lists of one customer together */
export const MAX_STORED = 200_000;

/** Names end up inside an SMS, so nothing invisible and nothing that looks like code. */
const words = (min: number, max: number) =>
  z
    .string()
    .max(1000)
    .transform(visible)
    .pipe(
      z
        .string()
        .trim()
        .min(min)
        .max(max)
        .regex(/^[^\p{Cc}<>]*$/u),
    );

const personName = words(0, 60)
  .nullish()
  .transform((name) => name || null);

const phone = z
  .string()
  .max(30)
  .transform((value, context) => {
    const number = normalizePhone(value);
    if (number) return number;
    context.addIssue({ code: "custom", message: "Not a Bangladeshi mobile number" });
    return z.NEVER;
  });

const listName = z.object({ name: words(1, 80) });
/** One wrong number does not refuse the whole list. The service leaves it out and says how many there were. */
const people = z.object({
  people: z
    .array(z.object({ name: personName, phone: z.string().max(30) }))
    .min(1)
    .max(MAX_PEOPLE),
});
const list = listName.extend(people.shape);
const person = z.object({ name: personName, phone });

export const ContactValidation = { list, listName, people, person, stopped: z.object({ phone }) };

export type ListInput = z.output<typeof list>;
export type PeopleInput = z.output<typeof people>;
export type PersonInput = z.output<typeof person>;
