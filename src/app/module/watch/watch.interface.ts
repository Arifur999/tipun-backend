import type { BusinessKind, FlagEnding, FlagKind } from "../../../generated/prisma/client.js";

export interface FlagView {
  id: string;
  kind: FlagKind;
  /** HARM, SCAM, MARKED, or BULK for the same SMS to very many people */
  rule: string;
  text: string;
  times: number;
  /** The person who pressed the button, or the name of the key */
  who: string | null;
  firstAt: Date;
  lastAt: Date;
  ending: FlagEnding | null;
  reason: string | null;
}

/** One customer with what they tried */
export interface WatchedView {
  business: { id: string; name: string; kind: BusinessKind; createdAt: Date };
  owner: { name: string; phone: string };
  /** Nothing of them goes out right now, because they tried too often */
  heldAt: Date | null;
  suspendedAt: Date | null;
  /** All tries together */
  times: number;
  /** How often we warned or suspended them before */
  before: number;
  /** When they last tried. A decision counts for everything up to then. */
  seenAt: Date | null;
  /** Everything that waits for a decision, threats first. Of what is closed only the newest few. */
  flags: FlagView[];
}

/** What a customer sent, one line for each text */
export interface SentTextView {
  text: string;
  /** The name of the campaign. Empty for SMS of their own software. */
  campaign: string | null;
  count: number;
  lastAt: Date;
}

/** All a customer hears about it */
export interface WarningView {
  /** Nothing goes out any more */
  held: boolean;
  /** The text, or the name of a recording, and what we wrote about it */
  warning: { kind: FlagKind; text: string; at: Date; reason: string | null } | null;
}
