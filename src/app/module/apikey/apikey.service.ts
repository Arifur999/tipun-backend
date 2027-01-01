import type { ApiKey, ApiKeyKind } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { spentToday } from "../../lib/dailySpend.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import { plainHash, randomText } from "../../utils/secrets.js";
import { requirePassword } from "../account/account.password.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { requireVerified } from "../kyc/kyc.level.js";
import type { KeyView, NewKey } from "./apikey.interface.js";
import { KEY_LIMITS, MAX_KEYS } from "./apikey.limits.js";
import type { ChangeKeyInput, NewKeyInput } from "./apikey.validation.js";

const PREFIX = { LIVE: "sk_live_", TEST: "sk_test_" };

const view = ({ id, name, kind, ending, allowedIps, dailyLimit, spentToday: spent, spentOn, enabled, lastUsedAt, createdAt }: ApiKey): KeyView => ({
  id,
  name,
  kind,
  ending,
  allowedIps,
  dailyLimit: dailyLimit?.toFixed(2) ?? null,
  spentToday: spentToday({ spentToday: spent, spentOn }),
  enabled,
  lastUsedAt,
  createdAt,
});

async function find(id: string, me: Customer) {
  const key = await prisma.apiKey.findFirst({ where: { id, businessId: me.business.id, removedAt: null } });
  if (!key) throw new AppError("NOT_FOUND");
  return key;
}

/** A live key spends money, so an open browser alone cannot make one or open it up. Turning one off never needs the password. */
async function requireForLive(kind: ApiKeyKind, password: string | undefined, me: Customer, visitor: Visitor) {
  if (kind !== "LIVE") return;
  if (password === undefined) throw new AppError("VALIDATION_FAILED");
  await requirePassword(password, me, visitor);
}

const all = async (me: Customer) =>
  (await prisma.apiKey.findMany({ where: { businessId: me.business.id, removedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] })).map(view);

const get = async (id: string, me: Customer) => view(await find(id, me));

async function create(input: NewKeyInput, me: Customer, visitor: Visitor): Promise<NewKey> {
  const businessId = me.business.id;
  if (input.kind === "LIVE") requireVerified(me.business);
  await countTry(KEY_LIMITS.create, businessId);
  const { password, ...about } = { password: undefined, ...input };
  await requireForLive(input.kind, password, me, visitor);
  if ((await prisma.apiKey.count({ where: { businessId, removedAt: null } })) >= MAX_KEYS) throw new AppError("KEYS_FULL");
  const key = PREFIX[input.kind] + randomText(40);
  return prisma.$transaction(async (tx) => {
    const { id } = await tx.apiKey.create({ data: { ...about, businessId, userId: me.id, hash: plainHash(key), ending: key.slice(-4) } });
    await logActivity({ action: "key.created", userId: me.id, businessId, visitor }, tx);
    return { id, key };
  });
}

/** A new name, other servers or another daily limit. The key itself stays the same. */
async function change(id: string, { name, allowedIps, dailyLimit, password }: ChangeKeyInput, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await countTry(KEY_LIMITS.change, businessId);
  const { kind } = await find(id, me);
  await requireForLive(kind, password, me, visitor);
  const guards = kind === "LIVE" ? { allowedIps, dailyLimit } : {};
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.apiKey.updateMany({ where: { id, businessId, removedAt: null }, data: { name, ...guards } });
    if (count === 0) throw new AppError("NOT_FOUND");
    await logActivity({ action: "key.changed", userId: me.id, businessId, visitor }, tx);
  });
}

/** A key that is off is refused from the very next request on. Shutting one is never counted: that has to work at any moment. */
async function turn(id: string, { on, password }: { on: boolean; password?: string }, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  if (on) {
    await countTry(KEY_LIMITS.change, businessId);
    await requireForLive((await find(id, me)).kind, password, me, visitor);
  }
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.apiKey.updateMany({ where: { id, businessId, removedAt: null }, data: { enabled: on } });
    if (count === 0) throw new AppError("NOT_FOUND");
    await logActivity({ action: on ? "key.on" : "key.off", userId: me.id, businessId, visitor }, tx);
  });
}

/** Takes a key off the list for good and shuts it, if it still was on. What it sent stays in the records. */
async function remove(id: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.apiKey.updateMany({ where: { id, businessId, removedAt: null }, data: { enabled: false, removedAt: new Date() } });
    if (count === 0) throw new AppError("NOT_FOUND");
    await logActivity({ action: "key.removed", userId: me.id, businessId, visitor }, tx);
  });
}

export const ApiKeyService = { all, get, create, change, turn, remove };
