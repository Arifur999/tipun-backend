import type { AreaOrder } from "../../../generated/prisma/client.js";
import type { AreaView } from "./area.interface.js";

type Row = AreaOrder & { voice: { name: string } | null };

export const withVoice = { voice: { select: { name: true } } } as const;

export function viewOf({ voice, offerPeople, offerTotal, offerNote, offerUntil, reached, spent, status, ...order }: Row): AreaView {
  const { id, channel, district, places, text, people, startAt, note, refusedFor, createdAt } = order;
  const isOver = status === "PRICED" && offerUntil !== null && offerUntil <= new Date();
  return {
    ...{ id, channel, district, places, text, people, startAt, note, refusedFor, createdAt },
    voice: voice?.name ?? null,
    status: isOver ? "OVER" : status,
    offer: offerPeople && offerTotal && offerUntil ? { people: offerPeople, total: offerTotal.toFixed(2), note: offerNote, until: offerUntil } : null,
    result: reached !== null && spent ? { people: reached, spent: spent.toFixed(2) } : null,
  };
}
