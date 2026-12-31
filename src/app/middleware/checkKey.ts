import { BlockList, isIP, isIPv6 } from "node:net";
import AppError from "../errorHelpers/AppError.js";
import { readPlatform } from "../lib/platform.js";
import { prisma } from "../lib/prisma.js";
import { requireVerified } from "../module/kyc/kyc.level.js";
import { countTry, networkOf, type Limit } from "../lib/throttle.js";
import catchAsync from "../shared/catchAsync.js";
import { plainHash } from "../utils/secrets.js";

/** Counted per network. A right key is never counted here. */
export const WRONG_KEY_LIMIT: Limit = { name: "key:wrong", max: 60, minutes: 10 };

const SECOND = 1000;
const BEARER = /^Bearer (sk_(?:live|test)_[A-Za-z0-9]{40})$/i;

/** The software of a customer, after its key was checked */
export interface Caller {
  keyId: string;
  /** With a test key nothing goes out and nothing is charged */
  isTest: boolean;
  business: { id: string; name: string };
}

/** The same address can be written in more than one way, so this compares addresses and not text. */
function isAllowed(ip: string, allowed: string[]) {
  const list = new BlockList();
  const family = (address: string) => (isIPv6(address) ? "ipv6" : "ipv4");
  allowed.forEach((address) => list.addAddress(address, family(address)));
  return isIP(ip) !== 0 && list.check(ip, family(ip));
}

const findKey = (key: string) =>
  prisma.apiKey.findUnique({
    where: { hash: plainHash(key), enabled: true },
    include: { business: { include: { members: { where: { role: "OWNER" }, select: { user: { select: { status: true } } } } } } },
  });

/** Lets a request through only with an API key that is on, from a server the key is tied to. */
export const checkKey = catchAsync(async (req, res, next) => {
  // An IPv4 address may arrive dressed up as IPv6
  const ip = (req.ip ?? "").replace(/^::ffff:(?=\d+\.)/i, "");
  const [, sent] = BEARER.exec(req.get("authorization") ?? "") ?? [];
  const key = sent ? await findKey(sent) : null;
  if (!key) {
    await countTry(WRONG_KEY_LIMIT, networkOf(ip));
    throw new AppError("KEY_WRONG");
  }
  if (key.business.suspendedAt || !key.business.members.some(({ user }) => user.status === "ACTIVE")) throw new AppError("ACCOUNT_SUSPENDED");
  if (key.kind === "LIVE") requireVerified(key.business);
  if (key.kind === "LIVE" && (await readPlatform()).stoppedAt) throw new AppError("UNAVAILABLE");
  // Someone may have stolen the key, so it does not read anything either
  if (key.kind === "LIVE" && key.business.stoppedAt) throw new AppError("SENDING_STOPPED");
  if (key.kind === "LIVE" && !isAllowed(ip, key.allowedIps))
    throw new AppError("IP_NOT_ALLOWED", undefined, `This key does not work from ${ip}. Add it to the key on the API keys page`);

  // Once a minute is close enough, and saves a write on every other request
  if (!key.lastUsedAt || key.lastUsedAt.getTime() < Date.now() - 60 * SECOND)
    await prisma.apiKey.updateMany({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  res.locals.caller = { keyId: key.id, isTest: key.kind === "TEST", business: { id: key.business.id, name: key.business.name } } satisfies Caller;
  next();
});
