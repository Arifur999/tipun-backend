import { z } from "zod";

/** Developers type this name into their code, so it has to be easy to type over: no odd signs, no double spaces. */
const name = z
  .string()
  .transform((value) => value.trim().replace(/ {2,}/g, " "))
  .refine((value) => /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{1,39}$/u.test(value), "Use 2 to 40 letters or digits");

export const VoiceValidation = { add: z.object({ name }) };
