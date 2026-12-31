import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { logger } from "../shared/logger.js";

/** What the supplier did with one SMS. BUSY means it surely did not go out and may be tried again. */
export type SmsResult = { state: "SENT"; supplierRef: string } | { state: "REFUSED"; problem: string } | { state: "BUSY" };

type Supplier = (to: string, text: string) => Promise<SmsResult>;

/** One entry per supplier. "log" is for development: the text shows up in the terminal and nobody gets an SMS. Numbers ending in 0000 are refused. */
const suppliers: Record<typeof env.SMS_SUPPLIER, Supplier> = {
  log: async (to, text) => {
    logger.info(`SMS to ${to}: ${text}`);
    return to.endsWith("0000") ? { state: "REFUSED", problem: "TEST" } : { state: "SENT", supplierRef: `log:${randomUUID()}` };
  },
};

/** Hands an SMS of a customer to the supplier. */
const deliver = (to: string, text: string) => suppliers[env.SMS_SUPPLIER](to, text);

/** Sends an SMS from Tipun itself, such as a login code. Throws when it did not go out. */
async function send(to: string, text: string) {
  const result = await suppliers[env.SMS_SUPPLIER](to, text);
  if (result.state !== "SENT") throw new Error(`The supplier did not take the SMS: ${result.state === "REFUSED" ? result.problem : result.state}`);
}

export const sms = { send, deliver };
