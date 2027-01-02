import type { EventName } from "./webhook.events.js";

/** What the panel shows. The secret itself is shown only when it is new. */
export interface WebhookView {
  url: string;
  /** The last four letters of the secret */
  ending: string;
  /** Until when the secret before this one works too */
  oldSecretUntil: Date | null;
  /** How the customer's server answered last. Null together with a `lastAt` means it did not answer. */
  lastStatus: number | null;
  lastAt: Date | null;
  /** How many messages of the last 30 days did not arrive */
  missed: number;
}

/** A message the customer's server did not take */
export interface MissedView {
  id: string;
  event: EventName;
  /** The number it is about, such as 01712345678 */
  to?: string;
  /** Null when there was no answer */
  lastStatus: number | null;
  /** When we try again by ourselves. Null when we have stopped. */
  nextAt: Date | null;
  createdAt: Date;
}

export interface NewSecret {
  /** Null when only the address changed */
  secret: string | null;
}
