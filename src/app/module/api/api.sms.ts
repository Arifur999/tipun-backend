import type { Sms } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { toAppError } from "../../errorHelpers/toAppError.js";
import { prisma } from "../../lib/prisma.js";
import { countTry, uncountTry } from "../../lib/throttle.js";
import type { Caller } from "../../middleware/checkKey.js";
import { readRef, refOf } from "../sms/sms.ref.js";
import { isScam } from "../sms/sms.rules.js";
import { queueOne } from "../sms/sms.send.js";
import { noteSame } from "../watch/watch.bulk.js";
import { forbidHarm, forbidScam } from "../watch/watch.flag.js";
import { API_LIMITS, phoneOf } from "./api.limits.js";
import type { SmsInput } from "./api.validation.js";

/** What a developer sees of an SMS. Names are written the way most APIs do it. */
export interface SmsAnswer {
  id: string;
  status: "queued" | "sent" | "failed";
  to: string;
  parts: number;
  cost: string;
}

const STATUS = { QUEUED: "queued", SENDING: "queued", SENT: "sent", REFUSED: "failed", STOPPED: "failed", CANCELLED: "failed" } as const;

const view = (sms: Sms): SmsAnswer => ({
  id: refOf("sms", sms),
  status: STATUS[sms.status],
  to: sms.phone.slice(3),
  parts: sms.parts,
  // One that failed gave its money back
  cost: STATUS[sms.status] === "failed" ? "0.00" : sms.price.toFixed(2),
});

/** The SMS an earlier request with the same Idempotency-Key sent */
async function findSame({ to, text, sender }: SmsInput, apiKeyId: string, onceKey: string) {
  const sms = await prisma.sms.findUnique({ where: { apiKeyId_onceKey: { apiKeyId, onceKey } } });
  if (sms && (sms.phone !== to || sms.text !== text || sms.sender !== sender)) throw new AppError("ONCE_KEY_REUSED");
  return sms;
}

async function send(input: SmsInput, onceKey: string | null, caller: Caller): Promise<SmsAnswer> {
  const { keyId, isTest, business } = caller;
  const earlier = onceKey ? await findSame(input, keyId, onceKey) : null;
  if (earlier) return view(earlier);
  if (input.sender && input.sender !== business.senderName) throw new AppError("SENDER_NOT_ON");
  const who = { businessId: business.id, kind: "API" as const, apiKeyId: keyId, isTest };
  await forbidHarm([input.text], who);
  await forbidScam([input.text], who, isScam);
  if (!isTest) await countTry(API_LIMITS.smsPerDay, phoneOf(caller, input.to));
  try {
    const sms = await queueOne({ businessId: business.id, phone: input.to, text: input.text, sender: input.sender, apiKeyId: keyId, onceKey, isTest });
    if (!isTest) noteSame({ businessId: business.id, apiKeyId: keyId, text: input.text });
    return view(sms);
  } catch (error) {
    if (!isTest) await uncountTry(API_LIMITS.smsPerDay, phoneOf(caller, input.to));
    // Two of the same requests at the same moment: the database let only one through
    const winner = onceKey && toAppError(error).code === "ALREADY_EXISTS" ? await findSame(input, keyId, onceKey) : null;
    if (winner) return view(winner);
    throw error;
  }
}

/** A test key sees only what test keys sent. SMS of a campaign belong to its report, and a code has an id of its own. */
async function get(ref: string, { business, isTest }: Caller) {
  const sms = await prisma.sms.findFirst({
    where: { id: readRef("sms", ref), businessId: business.id, isTest, campaignId: null, isCode: false, apiKeyId: { not: null } },
  });
  if (!sms) throw new AppError("NOT_FOUND");
  return view(sms);
}

/** With a test key the balance is always this. The real one is nobody's business when such a key gets lost. */
const TEST_BALANCE = "100.00";

async function balance({ business, isTest }: Caller) {
  if (isTest) return { balance: TEST_BALANCE };
  const { balance } = await prisma.business.findUniqueOrThrow({ where: { id: business.id }, select: { balance: true } });
  return { balance: balance.toFixed(2) };
}

export const ApiSmsService = { send, get, balance };
