import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { logger } from "../shared/logger.js";

/** Every order says this to the supplier, so no call ever costs more than one minute. */
export const MAX_CALL_SECONDS = 60;

export interface CallOrder {
  /** Our own name for the call. The supplier gives it back with the result. */
  id: string;
  to: string;
  /** What to play, as a WAV file */
  sound: Buffer;
  /** The keys that mean something. Every other key is ignored. */
  keys: string[];
  /** After so long the supplier hangs up */
  maxSeconds: number;
}

/** What became of a call */
export interface CallEnd {
  answered: boolean;
  seconds: number;
  pressed: string | null;
}

/**
 * What the supplier did with an order. BUSY means that surely nobody was called and it may be tried again.
 * The result comes later, through endCall(). A supplier who knows it at once gives it right here.
 */
export type CallResult = { state: "TAKEN"; supplierRef: string; end?: CallEnd } | { state: "REFUSED"; problem: string } | { state: "BUSY" };

type Supplier = (order: CallOrder) => Promise<CallResult>;

/**
 * Nobody is called. The end of the number says what happens, so everything can be tried: 0000 cannot be reached, any other 0 does not
 * pick up, and other digits are the key the person presses, if it means something.
 */
const pretend = async ({ to, keys }: Pick<CallOrder, "to" | "keys">): Promise<CallResult> => {
  if (to.endsWith("0000")) return { state: "REFUSED", problem: "TEST" };
  const last = to.slice(-1);
  const pressed = keys.includes(last) ? last : null;
  const end = last === "0" ? { answered: false, seconds: 0, pressed: null } : { answered: true, seconds: 20, pressed };
  return { state: "TAKEN", supplierRef: `test:${randomUUID()}`, end };
};

/** Nothing about calls works without a supplier. */
export const callsAreOn = env.CALL_SUPPLIER !== "none";

/** One entry per supplier. "log" is for development: the call shows up in the terminal and no phone rings. */
const suppliers: Record<typeof env.CALL_SUPPLIER, Supplier> = {
  none: async () => ({ state: "REFUSED", problem: "CALLS_OFF" }),
  log: async (order) => {
    logger.info(`Call to ${order.to}, ${order.sound.length} bytes of sound, listening for ${order.keys.join(", ") || "no key"}`);
    return pretend(order);
  },
};

/** Hands a call of a customer to the supplier. */
const place: Supplier = (order) => suppliers[env.CALL_SUPPLIER](order);

export const calls = { place, pretend };
