import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { logger } from "../shared/logger.js";

/** What the supplier did with one SMS. BUSY means it surely did not go out and may be tried again. */
export type SmsResult = { state: "SENT"; supplierRef: string } | { state: "REFUSED"; problem: string } | { state: "BUSY" };

/** `sender` is the name phones show. Null means our usual number. */
type Supplier = (to: string, text: string, sender: string | null) => Promise<SmsResult>;

/** Nobody gets anything. A number ending in 0000 is refused, so that can be tried too. */
const pretend = async (to: string): Promise<SmsResult> =>
  to.endsWith("0000") ? { state: "REFUSED", problem: "TEST" } : { state: "SENT", supplierRef: `test:${randomUUID()}` };

/** One entry per supplier. "log" is for development: the text shows up in the terminal and nobody gets an SMS. */
const suppliers: Record<typeof env.SMS_SUPPLIER, Supplier> = {
  log: async (to, text, sender) => {
    logger.info(`SMS to ${to}${sender ? ` from ${sender}` : ""}: ${text}`);
    return pretend(to);
  },
};

/** Hands an SMS of a customer to the supplier. */
const deliver: Supplier = (...message) => suppliers[env.SMS_SUPPLIER](...message);

/** The one answer after which an SMS may be sent again: it surely did not go out, and the number is fine. */
export class SmsBusy extends Error {}

/** Sends an SMS from Tipun itself, such as a login code. Throws when it did not go out. */
async function send(to: string, text: string) {
  const result = await suppliers[env.SMS_SUPPLIER](to, text, null);
  if (result.state === "BUSY") throw new SmsBusy("The supplier is too busy for an SMS");
  if (result.state === "REFUSED") throw new Error(`The supplier did not take the SMS: ${result.problem}`);
}

export const sms = { send, deliver, pretend };
