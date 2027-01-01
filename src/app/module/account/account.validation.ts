import { z } from "zod";
import { PASSWORD_MAX } from "../../utils/password.js";
import { code, email, newPassword, secondCode } from "../auth/auth.validation.js";

/** The password someone already has. Its rules were checked when it was made. */
export const password = z.string().min(1).max(PASSWORD_MAX);

export const AccountValidation = {
  password: z.object({ password, newPassword }),
  email: z.object({ email, password }),
  startApp: z.object({ password }),
  close: z.object({ password }),
  confirmApp: z.object({ code }),
  withCode: z.object({ password, code: secondCode }),
};

export type NewPasswordInput = z.output<typeof AccountValidation.password>;
export type NewEmailInput = z.output<typeof AccountValidation.email>;
export type WithCodeInput = z.output<typeof AccountValidation.withCode>;
