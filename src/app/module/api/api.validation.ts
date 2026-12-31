import { z } from "zod";
import { isOurName } from "../../utils/ourName.js";
import { normalizePhone, toEnglishDigits } from "../../utils/phone.js";
import { smsText } from "../sms/sms.validation.js";

/** A request without JSON gets these words. Everything else keeps its own. */
const needsJson = {
  error: ({ code }: { code?: string }) => (code === "invalid_type" ? "Send JSON, with the header Content-Type: application/json" : undefined),
};

/** These words reach developers as they are, right after the name of the field. */
const to = z.string('must be a mobile number in quotes, like "01712345678"').transform((value, context) => {
  const number = value.length <= 30 ? normalizePhone(value) : null;
  if (number) return number;
  context.addIssue({ code: "custom", message: "must be a Bangladeshi mobile number, like 01712345678" });
  return z.NEVER;
});

const SENDER = "must be the name we turned on for you";

const sms = z.strictObject(
  {
    to,
    text: smsText,
    /** The name phones show in place of a number */
    sender: z
      .string(SENDER)
      .max(11, SENDER)
      .transform((name) => name || null)
      .nullable()
      .default(null),
  },
  needsJson,
);

const otp = z.strictObject(
  {
    to,
    length: z.int("must be a number from 4 to 8").min(4, "must be a number from 4 to 8").max(8, "must be a number from 4 to 8").default(6),
    language: z.enum(["bn", "en"], 'must be "bn" or "en"').default("bn"),
    /** The name in front of the code, when it should not be the name of the business */
    brand: z
      .string("must be a text")
      .trim()
      .min(2, "must have 2 to 30 letters")
      .max(30, "must have 2 to 30 letters")
      .regex(/^[\p{L}\p{M}\p{N} .&'-]+$/u, "can have only letters, digits, spaces and . & ' -")
      // Phones turn "shop.com" into a link
      .refine((name) => !/\.[^ ]/.test(name), "must have a space after a dot")
      .refine((name) => !isOurName(name), "must be the name of your own business")
      .optional(),
  },
  needsJson,
);

const KEYS = 'must look like {"1": "confirm", "2": "cancel"}, with digits as names';

/** No invisible signs and no halves of an emoji, because the database refuses some of these */
const PLAIN_TEXT = /^[^\p{Cc}\p{Cs}]*$/u;
const VOICE = "must be the name of a recording";

const call = z.strictObject(
  {
    to,
    /** The name of a recording, as written on the Recordings page */
    voice: z.string(VOICE).trim().min(1, VOICE).max(60, VOICE).regex(PLAIN_TEXT, VOICE),
    /** What each key of the phone means. Without any, the person only listens. */
    keys: z
      .record(z.string().regex(/^\d$/, KEYS), z.string(KEYS).trim().min(1, KEYS).max(30, "can have words of up to 30 letters").regex(PLAIN_TEXT, KEYS), KEYS)
      .default({}),
  },
  needsJson,
);

const verify = z.strictObject(
  {
    id: z.string("must be the id you got when the code was sent").max(60, "must be the id you got when the code was sent"),
    code: z
      .string('must be a code in quotes, like "482913"')
      .transform((code) => toEnglishDigits(code).trim())
      .refine((code) => /^\d{4,8}$/.test(code), "must have 4 to 8 digits"),
  },
  needsJson,
);

/** The Idempotency-Key header. Without one every request sends an SMS or calls someone. */
const onceKey = z
  .string()
  .regex(/^[\x21-\x7e]{1,100}$/, "must have 1 to 100 letters, digits or signs and no spaces")
  .nullable();

export const ApiValidation = { sms, otp, call, verify, onceKey: z.object({ "Idempotency-Key": onceKey }) };

export type SmsInput = z.output<typeof sms>;
export type CallInput = z.output<typeof call>;
export type OtpInput = z.output<typeof otp>;
export type VerifyInput = z.output<typeof verify>;
