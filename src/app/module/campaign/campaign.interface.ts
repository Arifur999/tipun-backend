import type { SmsReply, SmsStatus } from "../../../generated/prisma/client.js";

/** Taka as text with both paisa digits */
type Taka = string;

/** NEXT waits for its start time, LIVE is sending. */
export type CampaignState = "DRAFT" | "NEXT" | "LIVE" | "PAUSED" | "FINISHED" | "CANCELLED";

/** What a draft costs if it starts now */
export interface PriceView {
  id: string;
  /** Who gets it: everyone in the list except the ones who asked to stop */
  people: number;
  stopped: number;
  /** SMS per person. A long name can make one person's SMS longer than another's. */
  minParts: number;
  maxParts: number;
  total: Taka;
  balance: Taka;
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
  hasLink: boolean;
  settledAt: Date | null;
  /** Why it does not move right now: it goes on at 9 AM, or tomorrow when this customer sent all they may today */
  waitsFor: "MORNING" | "TOMORROW" | null;
  /** What went out so far costs this much */
  spentSoFar: Taka;
  counts: Record<SmsStatus, number>;
  replies: Record<SmsReply, number>;
}

export interface CampaignSmsView {
  id: string;
  name: string | null;
  phone: string;
  status: SmsStatus;
  reply: SmsReply | null;
  sentAt: Date | null;
  repliedAt: Date | null;
}
