import { z } from "zod";
import { KycFileKind, KycStep } from "../../../generated/prisma/enums.js";
import { isOurName } from "../../utils/ourName.js";
import { toEnglishDigits } from "../../utils/phone.js";

const name = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[^\p{Cc}<>]+$/u, "Use letters and numbers");

/** An NID has 10, 13 or 17 digits, depending on how old the card is. */
const nid = z
  .string()
  .max(40)
  .transform((value) => toEnglishDigits(value).replace(/[\s-]/g, ""))
  .refine((value) => /^(\d{10}|\d{13}|\d{17})$/.test(value), "Must have 10, 13 or 17 digits");

/** The name phones show instead of a number. Networks take up to 11 English letters or digits. Empty is none. */
export const senderName = z
  .string()
  .trim()
  .transform((value) => value || null)
  .refine((value) => value === null || /^(?=.*[A-Za-z])[A-Za-z0-9 ]{3,11}$/.test(value), "Must have 3 to 11 English letters or digits")
  .refine((value) => value === null || !isOurName(value), "This is our name");

const file = z.object({ step: z.enum(KycStep), kind: z.enum(KycFileKind) });

export const KycValidation = {
  file,
  step: file.pick({ step: true }),
  IDENTITY: z.strictObject({ ownerName: name, nid }),
  PAPERS: z.strictObject({ businessName: name, senderName }),
};
