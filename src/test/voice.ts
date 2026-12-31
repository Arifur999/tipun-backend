import { prisma } from "../app/lib/prisma.js";
import { wav } from "./sound.js";

/** A recording we have listened to already, unless a test wants another state. */
export const newVoice = (businessId: string, form: { name?: string; status?: "WAITING" | "APPROVED" | "REFUSED" } = {}) =>
  prisma.voice.create({
    data: { businessId, name: "Order confirm", status: "APPROVED", seconds: 5, audio: new Uint8Array(wav()), ...form },
    select: { id: true },
  });
