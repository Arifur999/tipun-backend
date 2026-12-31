import type { Prisma } from "../../../generated/prisma/client.js";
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

/** The one that waits longest comes first, and the one we approved last. */
const tabs = {
  waiting: { where: { status: "WAITING" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  approved: { where: { status: "APPROVED" }, orderBy: [{ decidedAt: "desc" }, { id: "desc" }] },
} satisfies Record<string, Prisma.VoiceFindManyArgs>;
export const VOICE_TABS = Object.keys(tabs) as [keyof typeof tabs];

/** The recordings we have to listen to, or the ones calls may play. */
async function list(tab: keyof typeof tabs, { take, skip }: Paging): Promise<{ voices: VoiceToHear[]; total: number }> {
  const { where, orderBy } = tabs[tab];
  const [voices, total] = await Promise.all([
    prisma.voice.findMany({ where, orderBy, take, skip, select: { id: true, name: true, seconds: true, createdAt: true, business } }),
    prisma.voice.count({ where }),
  ]);
  return { voices, total };
}

async function sound(id: string) {
  const voice = await prisma.voice.findUnique({ where: { id }, select: { audio: true } });
  if (!voice) throw new AppError("NOT_FOUND");
  return Buffer.from(voice.audio);
}

/**
 * Lets a recording be used in calls, or says why not. The customer hears about it. An approved one can still be refused:
 * from then on soundOf() gives nothing, so calls that wait are not made and their money goes back.
 */
async function decide(id: string, reason: string | null, admin: Me, visitor: Visitor) {
  const where: Prisma.VoiceWhereInput = { id, status: reason ? { in: ["WAITING", "APPROVED"] } : "WAITING" };
  const decision = { status: reason ? ("REFUSED" as const) : ("APPROVED" as const), refusedFor: reason, decidedAt: new Date() };
  const businessId = await prisma.$transaction(async (tx) => {
    const [voice] = await tx.voice.updateManyAndReturn({ where, data: decision, select: { businessId: true, name: true } });
    if (!voice) throw new AppError("ALREADY_DONE");
    const note = reason ? `${voice.name}: ${reason}` : voice.name;
    await logActivity({ action: reason ? "voice.refused" : "voice.approved", userId: admin.id, businessId: voice.businessId, note, visitor }, tx);
    return voice.businessId;
  });
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  inBackground("SMS about a recording", () => sms.send(user.phone, smsText.voice(user.language, reason)));
}

export const VoiceReview = { list, sound, decide };
