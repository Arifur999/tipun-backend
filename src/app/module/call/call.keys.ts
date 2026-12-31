import type { Call, SmsReply } from "../../../generated/prisma/client.js";

/** What the keys mean in every campaign. The recording has to say so. */
export const CAMPAIGN_KEYS: Record<string, SmsReply | "STOP"> = { 1: "CONFIRMED", 2: "CANCELLED", 3: "CALL_ME", 9: "STOP" };

/** What the keys mean to the customer's own software */
export const meaningsOf = ({ keys }: Pick<Call, "keys">) => (keys ?? {}) as Record<string, string>;

/** The keys a call listens to */
export const keysOf = (call: Pick<Call, "keys" | "campaignId">) => Object.keys(call.campaignId ? CAMPAIGN_KEYS : meaningsOf(call));
