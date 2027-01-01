import type { MessageView } from "../overview/overview.interface.js";

/** One SMS or call that has left us, with what was in it and what it cost */
export type SentView = MessageView & {
  name: string | null;
  /** The text of an SMS, with dots in place of a code. For a call the name of the recording, as long as there is one. */
  what: string | null;
  seconds: number | null;
  /** What did not go out and a call nobody picked up cost nothing */
  cost: string;
};

/** The same for a Super Admin, with the customer it came from */
export type FoundView = SentView & { business: { id: string; name: string } };
