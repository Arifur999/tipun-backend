import type { Voice } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import type { Paging } from "../../shared/paging.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import type { VoiceToHear } from "./voice.interface.js";

const business = { select: { id: true, name: true, kind: true, createdAt: true } } as const;

export const countWaiting = () => prisma.voice.count({ where: { status: "WAITING" } });

/** The recordings we have to listen to, the one that waits longest first. */
async function waiting({ take, skip }: Paging): Promise<{ voices: VoiceToHear[]; total: number }> {
  const [voices, total] = await Promise.all([
    prisma.voice.findMany({
      where: { status: "WAITING" },
      select: { id: true, name: true, seconds: true, createdAt: true, business },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take,
      skip,
    }),
    countWaiting(),
  ]);
  return { voices, total };
}

async function sound(id: string) {
  const voice = await prisma.voice.findUnique({ where: { id }, select: { audio: true } });
  if (!voice) throw new AppError("NOT_FOUND");
  return Buffer.from(voice.audio);
}

/** Lets a recording be used in calls, or says why not. The customer hears about it. */
async function decide(id: string, reason: string | null, admin: Me, visitor: Visitor) {
  const decision: Partial<Voice> = { status: reason ? "REFUSED" : "APPROVED", refusedFor: reason, decidedAt: new Date() };
  const businessId = await prisma.$transaction(async (tx) => {
    const [voice] = await tx.voice.updateManyAndReturn({ where: { id, status: "WAITING" }, data: decision, select: { businessId: true, name: true } });
    if (!voice) throw new AppError("ALREADY_DONE");
    const note = reason ? `${voice.name}: ${reason}` : voice.name;
    await logActivity({ action: reason ? "voice.refused" : "voice.approved", userId: admin.id, businessId: voice.businessId, note, visitor }, tx);
    return voice.businessId;
  });
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  inBackground("SMS about a recording", () => sms.send(user.phone, smsText.voice(user.language, reason)));
}

export const VoiceReview = { waiting, sound, decide };
