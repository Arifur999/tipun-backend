import type { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { callsAreOn } from "../../lib/call.js";
import { lockBusiness } from "../../lib/lockBusiness.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { requireVerified } from "../kyc/kyc.level.js";
import type { Voices, VoiceView } from "./voice.interface.js";
import { MAX_VOICES, VOICE_LIMITS } from "./voice.limits.js";
import { readSound } from "./voice.sound.js";

/** Everything but the sound, which is large */
const shown = { id: true, name: true, status: true, refusedFor: true, seconds: true, createdAt: true } satisfies Prisma.VoiceSelect;

const all = async (me: Customer): Promise<Voices> => ({
  callsAreOn,
  voices: await prisma.voice.findMany({ where: { businessId: me.business.id }, select: shown, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
});

/** Saves a recording. Nobody hears it before a Super Admin has listened to it. It takes the place of a refused one with the same name. */
async function add({ name, file }: { name: string; file: Buffer }, me: Customer, visitor: Visitor): Promise<VoiceView> {
  const businessId = me.business.id;
  if (!callsAreOn) throw new AppError("CALLS_OFF");
  requireVerified(me.business);
  await countTry(VOICE_LIMITS.add, businessId);
  const { seconds, audio } = readSound(file);
  return prisma.$transaction(async (tx) => {
    // Two uploads at the same moment are counted one after the other
    await lockBusiness(tx, businessId);
    await tx.voice.deleteMany({ where: { businessId, name, status: "REFUSED" } });
    if ((await tx.voice.count({ where: { businessId } })) >= MAX_VOICES) throw new AppError("VOICES_FULL");
    await logActivity({ action: "voice.added", userId: me.id, businessId, note: name, visitor }, tx);
    return tx.voice.create({ data: { businessId, name, seconds, audio: new Uint8Array(audio) }, select: shown });
  });
}

async function sound(id: string, me: Customer) {
  const voice = await prisma.voice.findFirst({ where: { id, businessId: me.business.id }, select: { audio: true } });
  if (!voice) throw new AppError("NOT_FOUND");
  return Buffer.from(voice.audio);
}

async function remove(id: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const [voice] = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM voices WHERE id = ${id}::uuid AND "businessId" = ${businessId}::uuid FOR UPDATE`;
    if (!voice) throw new AppError("NOT_FOUND");
    const isPlanned = await tx.campaign.count({ where: { voiceId: id, status: { notIn: ["FINISHED", "CANCELLED"] } } });
    const isPlaying = await tx.call.count({ where: { voiceId: id, status: { in: ["QUEUED", "CALLING"] } } });
    const isOrdered = await tx.areaOrder.count({ where: { voiceId: id, status: { in: ["ASKED", "PRICED", "ACCEPTED"] } } });
    if (isPlanned + isPlaying + isOrdered > 0) throw new AppError("VOICE_IN_USE");
    await tx.voice.delete({ where: { id } });
    await logActivity({ action: "voice.deleted", userId: me.id, businessId, note: voice.name, visitor }, tx);
  });
}

export const VoiceService = { all, add, sound, remove };
