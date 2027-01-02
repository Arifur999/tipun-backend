import AppError from "../../errorHelpers/AppError.js";
import type { Customer } from "../auth/auth.interface.js";

/** For what costs money or goes out to people. The owner says who of the team may do that. */
export function requireSend({ business }: Customer) {
  if (!business.maySend) throw new AppError("MAY_NOT_SEND");
}
