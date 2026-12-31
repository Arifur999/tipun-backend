import { z } from "zod";
import { PASSWORD_MAX, PASSWORD_MIN } from "../../utils/password.js";
import { normalizePhone, toEnglishDigits } from "../../utils/phone.js";
import { isOurName } from "../../utils/ourName.js";

/** The database refuses some of these, so stop them at the door */
const NO_CONTROL_CHARACTERS = /^\P{Cc}*$/u;

const phone = z
  .string()
  .max(30)
  .transform((value, ctx) => {
    const normal = normalizePhone(value);
    if (normal) return normal;
    ctx.addIssue({ code: "custom", message: "Enter a Bangladeshi mobile number" });
    return z.NEVER;
  });

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter an email address"));
const newPassword = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);
const code = z
  .string()
  .max(20)
  .transform((value) => toEnglishDigits(value).trim())
  .pipe(z.string().regex(/^\d{6}$/, "Enter the 6 digits"));

const signup = z.object({
  kind: z.enum(["OWN_BUSINESS", "SOFTWARE_COMPANY"]),
  businessName: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[^\p{Cc}<>]+$/u, "Use letters and numbers")
    .refine((name) => !isOurName(name), "This is our name"),
  phone,
  email,
  password: newPassword,
  acceptedTerms: z.literal(true),
  language: z.enum(["bn", "en"]),
});

const login = z.object({
  /** A mobile number or an email address. Anything else is looked up too and simply not found, so the answer stays the same. */
  identifier: z
    .string()
    .trim()
    .min(1)
    .max(254)
    .regex(NO_CONTROL_CHARACTERS)
    .transform((value) => normalizePhone(value) ?? value.toLowerCase()),
  password: z.string().min(1).max(PASSWORD_MAX),
});

const linkToken = z.string().regex(/^[\w-]{10,200}$/);

export const AuthValidation = {
  signup,
  signupId: z.object({ signupId: z.uuid() }),
  signupCode: z.object({ signupId: z.uuid(), code }),
  login,
  loginCode: z.object({ code, rememberDevice: z.boolean() }),
  forgotPassword: z.object({ email }),
  resetPassword: z.object({ token: linkToken, password: newPassword }),
  confirmEmail: z.object({ token: linkToken }),
};

export type SignupInput = z.output<typeof signup>;
export type LoginInput = z.output<typeof login>;
