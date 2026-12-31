import AppError from "../errorHelpers/AppError.js";
import { keyedHash } from "../utils/secrets.js";
import { prisma } from "./prisma.js";

export interface Limit {
  /** What is counted, for example "login:phone" */
  name: string;
  max: number;
  minutes: number;
}

const keyOf = (limit: Limit, who: string) => `${limit.name}:${keyedHash(who)}`;

/**
 * Counts one try and refuses it when the window is full. Counting happens in one database statement,
 * so many requests at the same moment, or several servers, cannot slip past it.
 */
export async function countTry(limit: Limit, who: string) {
  const resetAt = new Date(Date.now() + limit.minutes * 60_000);
  const [row] = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
    INSERT INTO throttles (key, count, "resetAt") VALUES (${keyOf(limit, who)}, 1, ${resetAt})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN throttles."resetAt" <= now() THEN 1 ELSE throttles.count + 1 END,
      "resetAt" = CASE WHEN throttles."resetAt" <= now() THEN excluded."resetAt" ELSE throttles."resetAt" END
    RETURNING count, "resetAt"`;
  if (row && row.count > limit.max) throw new AppError("TOO_MANY_TRIES", Math.max(1, Math.ceil((row.resetAt.getTime() - Date.now()) / 1000)));
}

/** Forgets the tries, for example after the right password. */
export const clearTries = (limit: Limit, who: string) => prisma.throttle.deleteMany({ where: { key: keyOf(limit, who) } });
