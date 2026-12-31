import { z } from "zod";
import { visible } from "../../utils/visible.js";

const MAX_TEXT = 600;

/** The text of an SMS. Line breaks are fine, other invisible signs are not. */
export const smsText = z
  .string("must be a text")
  .transform(visible)
  .pipe(
    z
      .string()
      .trim()
      .min(1, "cannot be empty")
      .max(MAX_TEXT, `can have at most ${MAX_TEXT} letters`)
      .regex(/^[^\p{Cc}]*(\n[^\p{Cc}]*)*$/u, "holds a sign that cannot go into an SMS"),
  );
