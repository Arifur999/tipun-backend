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
}

export interface NewSecret {
  /** Null when only the address changed */
  secret: string | null;
}
