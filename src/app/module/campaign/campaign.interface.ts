import type { BusinessKind, CallStatus, SmsReply, SmsStatus } from "../../../generated/prisma/client.js";

/** Taka as text with both paisa digits */
type Taka = string;

/** REVIEW waits until one of us has read it, NEXT waits for its start time, LIVE is sending. */
export type CampaignState = "DRAFT" | "REVIEW" | "NEXT" | "LIVE" | "PAUSED" | "FINISHED" | "CANCELLED";

/** What a draft costs if it starts now */
export interface PriceView {
  id: string;
  /** Null is as soon as someone presses start */
  startAt: Date | null;
  /** Who gets it: everyone in the list except the ones who asked to stop */
  people: number;
  stopped: number;
  /** SMS per person. A long name can make one person's SMS longer than another's. */
  minParts: number;
  maxParts: number;
  /** Everything together, and only the calls if everyone has to be called */
  total: Taka;
  callTotal: Taka;
  /** The monthly fee, if this is the first thing they send in a month. Mostly "0.00". */
  fee: Taka;
  balance: Taka;
  /** When it was saved like this. Starting it with this time starts exactly what the customer saw, and not what someone else wrote since. */
  savedAt: Date;
}

export interface CampaignView {
  id: string;
  name: string;
  state: CampaignState;
  startAt: Date | null;
  people: number;
  /** The most it can cost, and what it really cost once it is over */
  held: Taka;
  spent: Taka | null;
  createdAt: Date;
}

export interface CampaignDetail extends CampaignView {
  listId: string | null;
  text: string;
  /** The name it goes out under. Null means our usual number. */
  sender: string | null;
  hasLink: boolean;
  /** Who does not answer the SMS gets a call so many hours later. The name is gone when the recording was deleted. */
  call: { voiceId: string | null; name: string | null; after: number } | null;
  /** When the next person gets a call, if they have not answered by then */
  nextCallAt: Date | null;
  /** Why we did not let it go out, for the customer to read */
  refusedFor: string | null;
  settledAt: Date | null;
  /** Why it does not move right now: it goes on at 9 AM, or tomorrow when this customer sent all they may today */
  waitsFor: "MORNING" | "TOMORROW" | null;
  /** What went out so far costs this much */
  spentSoFar: Taka;
  counts: Record<SmsStatus, number>;
  calls: Record<CallStatus, number>;
  replies: Record<SmsReply, number>;
  /** The SMS reached them, and they answered neither it nor a call */
  noReply: number;
  /** The SMS did not reach them, and they answered no call either */
  unsent: number;
}

export interface CampaignSmsView {
  id: string;
  name: string | null;
  phone: string;
  status: SmsStatus;
  reply: SmsReply | null;
  sentAt: Date | null;
  repliedAt: Date | null;
  call: { status: CallStatus; pressed: string | null } | null;
}

/** A campaign that waits for a Super Admin */
export interface ReviewView {
  id: string;
  business: { id: string; name: string; kind: BusinessKind; createdAt: Date };
  text: string;
  /** The name it goes out under. Null means our usual number. */
  sender: string | null;
  /** A few SMS exactly as people would get them, the ones that met a rule first */
  examples: string[];
  people: number;
  held: Taka;
  /** Names of the rules it met */
  doubts: string[];
  /** The recording that people who do not answer hear in a call, or null when nobody is called */
  call: { name: string; after: number } | null;
  startAt: Date | null;
  since: Date;
}
