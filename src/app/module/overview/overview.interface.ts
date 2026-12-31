import type { CallStatus, SmsReply, SmsStatus } from "../../../generated/prisma/client.js";

export interface OverviewDay {
  day: string;
  /** SMS that went out and calls somebody picked up */
  sms: number;
  calls: number;
  spent: string;
}

interface Message {
  id: string;
  phone: string;
  at: Date;
  /** The campaign or the API key it belongs to */
  from: string | null;
}

/** An SMS, one with a code, or a call that has left us */
export type MessageView = Message &
  ({ kind: "SMS" | "CODE"; status: SmsStatus; reply: SmsReply | null } | { kind: "CALL"; status: CallStatus; pressed: string | null });

export interface OverviewView {
  /** The last seven, today at the end */
  days: OverviewDay[];
  today: {
    /** SMS that could not be sent, and calls nobody picked up */
    unsent: number;
    missed: number;
    confirmed: number;
    cancelled: number;
    callMe: number;
  };
  /** Campaigns where people said no or want a call, since yesterday */
  answers: { campaignId: string; name: string; cancelled: number; callMe: number }[];
  latest: MessageView[];
}
