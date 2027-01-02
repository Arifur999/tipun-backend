import { z } from "zod";
import { PASSWORD_MAX, PASSWORD_MIN } from "../../utils/password.js";
import { normalizePhone, toEnglishDigits } from "../../utils/phone.js";
import { isOurName } from "../../utils/ourName.js";

/** The database refuses some of these, so stop them at the door */
const NO_CONTROL_CHARACTERS = /^\P{Cc}*$/u;

export const phone = z
  .string()
  .max(30)
  .transform((value, ctx) => {
    const normal = normalizePhone(value);
    if (normal) return normal;
    ctx.addIssue({ code: "custom", message: "Enter a Bangladeshi mobile number" });
    return z.NEVER;
  });

export const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter an email address"));
export const newPassword = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);
/** From an SMS or from the app, which likes to write 123 456 */
export const code = z
  .string()
  .max(20)
  .transform((value) => toEnglishDigits(value).replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "Enter the 6 digits"));

/** One of the ten codes people keep on paper in case they lose their phone: abcde-FGHIJ */
const backupCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/);

export const secondCode = z.union([code, backupCode]);

export const businessName = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[^\p{Cc}<>]+$/u, "Use letters and numbers")
  .refine((name) => !isOurName(name), "This is our name");

const signup = z.object({
  kind: z.enum(["OWN_BUSINESS", "SOFTWARE_COMPANY"]),
  businessName,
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

const admin = z.object({ name: z.string().trim().min(2).max(80).regex(NO_CONTROL_CHARACTERS), phone, email, password: newPassword });

/** What stands behind the # in a link we sent */
export const linkToken = z.string().regex(/^[\w-]{10,200}$/);

export const AuthValidation = {
  signup,
  signupId: z.object({ signupId: z.uuid() }),
  signupCode: z.object({ signupId: z.uuid(), code }),
  login,
  loginCode: z.object({ code: secondCode, rememberDevice: z.boolean() }),
  forgotPassword: z.object({ email }),
  resetPassword: z.object({ token: linkToken, password: newPassword }),
  confirmEmail: z.object({ token: linkToken }),
  /** Typed on the server, see scripts/makeAdmin.ts */
  admin,
};

export type SignupInput = z.output<typeof signup>;
export type AdminInput = z.output<typeof admin>;
export type LoginInput = z.output<typeof login>;
