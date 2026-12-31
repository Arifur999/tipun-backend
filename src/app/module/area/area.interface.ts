import type { AccountLevel, AreaChannel, AreaStatus, BusinessKind } from "../../../generated/prisma/client.js";

/** What a customer sees of an order. Amounts are text with both paisa digits. */
export interface AreaView {
  id: string;
  channel: AreaChannel;
  /** One of area.districts.ts, in capitals */
  district: string;
  places: string | null;
  text: string | null;
  /** The name of the recording for calls */
  voice: string | null;
  people: number;
  startAt: Date | null;
  note: string | null;
  /** OVER is an offer nobody said yes to in time */
  status: AreaStatus | "OVER";
  offer: { people: number; total: string; note: string | null; until: Date } | null;
  /** How many people got it in the end, and what it cost */
  result: { people: number; spent: string } | null;
  refusedFor: string | null;
  createdAt: Date;
}

/** The same for a Super Admin, who has to ask a supplier */
export interface AreaToDo extends AreaView {
  business: { id: string; name: string; kind: BusinessKind; level: AccountLevel; createdAt: Date; suspendedAt: Date | null };
  voiceId: string | null;
  /** What the supplier takes from us */
  cost: string | null;
}
