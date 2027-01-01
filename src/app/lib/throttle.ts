import { isIPv6 } from "node:net";
import AppError, { type ErrorCode } from "../errorHelpers/AppError.js";
import { keyedHash } from "../utils/secrets.js";
import { prisma } from "./prisma.js";

export interface Limit {
  /** What is counted, for example "login:phone" */
  name: string;
  max: number;
  minutes: number;
  /** What to answer when it is full, if not "too many tries" */
  reason?: ErrorCode;
}

const keyOf = (limit: Limit, who: string) => `${limit.name}:${keyedHash(who)}`;

/**
 * Counts one try and refuses it when the window is full. Counting happens in one database statement,
 * so many requests at the same moment, or several servers, cannot slip past it. Gives back which try this was.
 */
export async function countTry(limit: Limit, who: string) {
  const resetAt = new Date(Date.now() + limit.minutes * 60_000);
  const [row] = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
    INSERT INTO throttles (key, count, "resetAt") VALUES (${keyOf(limit, who)}, 1, ${resetAt})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN throttles."resetAt" <= now() THEN 1 ELSE throttles.count + 1 END,
      "resetAt" = CASE WHEN throttles."resetAt" <= now() THEN excluded."resetAt" ELSE throttles."resetAt" END
    RETURNING count, "resetAt"`;
  if (row && row.count > limit.max) throw new AppError(limit.reason ?? "TOO_MANY_TRIES", Math.max(1, Math.ceil((row.resetAt.getTime() - Date.now()) / 1000)));
  return row?.count ?? 1;
}

/** Takes one try back, for something that did not happen after all. */
export const uncountTry = (limit: Limit, who: string) =>
  prisma.throttle.updateMany({ where: { key: keyOf(limit, who), count: { gt: 0 } }, data: { count: { decrement: 1 } } });

/** Whether the next try would be refused */
export const isFull = async (limit: Limit, who: string) =>
  (await prisma.throttle.count({ where: { key: keyOf(limit, who), count: { gte: limit.max }, resetAt: { gt: new Date() } } })) > 0;

/** Refuses who is already over the limit, without counting this one. For what only becomes a try when it turns out wrong. */
export async function refuseIfFull(limit: Limit, who: string) {
  const row = await prisma.throttle.findUnique({ where: { key: keyOf(limit, who) } });
  const left = row ? row.resetAt.getTime() - Date.now() : 0;
  if (row && left > 0 && row.count >= limit.max) throw new AppError(limit.reason ?? "TOO_MANY_TRIES", Math.ceil(left / 1000));
}

/** One connection owns a whole /64 of IPv6 addresses, so those count as one visitor. */
export function networkOf(ip: string) {
  if (!isIPv6(ip)) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = tail === undefined ? start : [...start, ...Array<string>(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end];
  // ::ffff:1.2.3.4 is an IPv4 address in disguise
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1);
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}

/** Forgets the tries, for example after the right password. */
export const clearTries = (limit: Limit, who: string) => prisma.throttle.deleteMany({ where: { key: keyOf(limit, who) } });
