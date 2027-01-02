import { z } from "zod";
import { password } from "../account/account.validation.js";
import { email, linkToken, newPassword, phone } from "../auth/auth.validation.js";

const name = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[^\p{Cc}<>]+$/u);

const invite = z.object({ name, phone, maySend: z.boolean(), password });
const join = z.object({
  token: linkToken,
  email,
  password: newPassword,
  acceptedTerms: z.literal(true),
  language: z.enum(["bn", "en"]),
});

export const TeamValidation = {
  invite,
  allow: z.object({ password }),
  look: z.object({ token: linkToken }),
  join,
};

export type InviteInput = z.output<typeof invite>;
export type JoinInput = z.output<typeof join>;
