import type { Call } from "../../../generated/prisma/client.js";
import { refOf } from "../sms/sms.ref.js";
import { meaningsOf } from "./call.keys.js";

/** What a developer sees of a call, in an answer and in a webhook. Names are written the way most APIs do it. */
export interface CallAnswer {
  id: string;
  status: "queued" | "calling" | "answered" | "no_answer" | "failed";
  to: string;
  /** The key the person pressed, and what the developer said it means */
  key: string | null;
  action: string | null;
  seconds: number | null;
  /** What it costs once it is over, and the most it can cost until then */
  cost: string;
}

const STATUS = {
  QUEUED: "queued",
  CALLING: "calling",
  ANSWERED: "answered",
  MISSED: "no_answer",
  REFUSED: "failed",
  NOT_NEEDED: "failed",
  STOPPED: "failed",
  CANCELLED: "failed",
} as const;

export function viewOf(call: Call): CallAnswer {
  const status = STATUS[call.status];
  const isFree = status === "no_answer" || status === "failed";
  return {
    id: refOf("call", call),
    status,
    to: call.phone.slice(3),
    key: call.pressed,
    action: call.pressed ? (meaningsOf(call)[call.pressed] ?? null) : null,
    seconds: call.seconds,
    cost: isFree ? "0.00" : call.price.toFixed(2),
  };
}
