import type { Work } from "./messages.js";
import { prisma, type Tx } from "./prisma.js";

const ONLY = { id: 1 };

/** The switches for everyone at once. Without a row, nothing was ever switched. */
export async function readPlatform(db: Tx = prisma) {
  const row = await db.platform.findUnique({ where: ONLY });
  return {
    stoppedAt: row?.stoppedAt ?? null,
    rulesOff: row?.rulesOff ?? [],
    told: (row?.told ?? null) as Partial<Record<Work, number>> | null,
    toldAt: row?.toldAt ?? null,
  };
}

export const changePlatform = (tx: Tx, change: { stoppedAt?: Date | null; rulesOff?: string[]; told?: Record<Work, number> }) =>
  tx.platform.upsert({ where: ONLY, create: { ...ONLY, ...change }, update: change });
