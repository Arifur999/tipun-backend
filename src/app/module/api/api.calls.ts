import type { Call } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { isGone } from "../../errorHelpers/databaseError.js";
import { toAppError } from "../../errorHelpers/toAppError.js";
import { callsAreOn } from "../../lib/call.js";
import { isDaytime, secondsToMorning } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { countTry, uncountTry } from "../../lib/throttle.js";
import type { Caller } from "../../middleware/checkKey.js";
import { meaningsOf } from "../call/call.keys.js";
import { queueCall } from "../call/call.send.js";
import { viewOf, type CallAnswer } from "../call/call.view.js";
import { readRef } from "../sms/sms.ref.js";
import { API_LIMITS, phoneOf } from "./api.limits.js";
import type { CallInput } from "./api.validation.js";

const sameKeys = (call: Call, keys: CallInput["keys"]) => JSON.stringify(meaningsOf(call)) === JSON.stringify(keys);

/** The call an earlier request with the same Idempotency-Key made */
async function findSame({ to, voice, keys }: CallInput, apiKeyId: string, onceKey: string) {
  const call = await prisma.call.findUnique({ where: { apiKeyId_onceKey: { apiKeyId, onceKey } }, include: { voice: { select: { name: true } } } });
  // A test call has no recording, and a recording can be deleted later
  const isSame = !call || (call.phone === to && sameKeys(call, keys) && (!call.voice || call.voice.name === voice));
  if (!isSame) throw new AppError("ONCE_KEY_REUSED");
  return call;
}

/** Everything that has to be right before a real phone rings. Gives back the recording to play. */
async function requireAllowed({ to: phone, voice: name }: CallInput, caller: Caller) {
  const businessId = caller.business.id;
  if (!callsAreOn) throw new AppError("CALLS_OFF");
  const voice = await prisma.voice.findUnique({ where: { businessId_name: { businessId, name } }, select: { id: true, status: true } });
  if (voice?.status !== "APPROVED")
    throw new AppError("VOICE_NOT_READY", undefined, voice ? "This recording is not approved yet, see the Recordings page" : undefined);
  if (!isDaytime(new Date())) throw new AppError("NIGHT", secondsToMorning());
  if (await prisma.stoppedNumber.count({ where: { businessId, phone } })) throw new AppError("PERSON_STOPPED");
  await countTry(API_LIMITS.callsPerDay, phoneOf(caller, phone));
  return voice.id;
}

async function make(input: CallInput, onceKey: string | null, caller: Caller): Promise<CallAnswer> {
  const { keyId, isTest, business } = caller;
  const earlier = onceKey ? await findSame(input, keyId, onceKey) : null;
  if (earlier) return viewOf(earlier);
  // With a test key nobody is called, so any name works, at any time of the day
  const voiceId = isTest ? null : await requireAllowed(input, caller);
  try {
    return viewOf(await queueCall({ businessId: business.id, apiKeyId: keyId, onceKey, isTest, phone: input.to, voiceId, keys: input.keys }));
  } catch (error) {
    if (!isTest) await uncountTry(API_LIMITS.callsPerDay, phoneOf(caller, input.to));
    // Two of the same requests at the same moment: the database let only one through
    const winner = onceKey && toAppError(error).code === "ALREADY_EXISTS" ? await findSame(input, keyId, onceKey) : null;
    if (winner) return viewOf(winner);
    // The recording was deleted in the same moment
    throw isGone(error) ? new AppError("VOICE_NOT_READY") : error;
  }
}

/** A test key sees only what test keys did. The calls of a campaign belong to its report. */
async function get(ref: string, { business, isTest }: Caller) {
  const call = await prisma.call.findFirst({ where: { id: readRef("call", ref), businessId: business.id, isTest, campaignId: null } });
  if (!call) throw new AppError("NOT_FOUND");
  return viewOf(call);
}

export const ApiCallService = { make, get };
