import { env } from "../../config/env.js";
import { logger } from "../shared/logger.js";

type Supplier = (to: string, text: string) => Promise<void>;

/** One entry per supplier. "log" is for development: the text shows up in the terminal and nobody gets an SMS. */
const suppliers: Record<typeof env.SMS_SUPPLIER, Supplier> = {
  log: async (to, text) => logger.info(`SMS to ${to}: ${text}`),
};

/** Sends an SMS from Tipun itself, such as a login code. Customer campaigns will not go through here. */
export const sms = { send: (to: string, text: string) => suppliers[env.SMS_SUPPLIER](to, text) };
