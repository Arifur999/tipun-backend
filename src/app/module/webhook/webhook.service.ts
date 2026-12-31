import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { prisma } from "../../lib/prisma.js";
import { countTry, type Limit } from "../../lib/throttle.js";
import { seal, unseal } from "../../utils/seal.js";
import { randomText } from "../../utils/secrets.js";
import { requirePassword } from "../account/account.password.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { aboutWebhook, bringTest } from "./webhook.events.js";
import type { NewSecret, WebhookView } from "./webhook.interface.js";

/** Counted per business */
export const WEBHOOK_LIMITS = {
  change: { name: "webhook:change", max: 30, minutes: 60 },
  test: { name: "webhook:test", max: 20, minutes: 10 },
} satisfies Record<string, Limit>;

const DAY = 86_400_000;

const makeSecret = () => `whsec_${randomText(40)}`;

async function find({ business }: Customer) {
  const webhook = await prisma.webhook.findUnique({ where: { businessId: business.id } });
  if (!webhook) throw new AppError("NOT_FOUND");
  return webhook;
}

async function get(me: Customer): Promise<WebhookView | null> {
  const webhook = await prisma.webhook.findUnique({ where: { businessId: me.business.id } });
  if (!webhook) return null;
  const { url, secret, oldSecretUntil, lastStatus, lastAt } = webhook;
  const ending = unseal(secret, aboutWebhook(me.business.id)).slice(-4);
  return { url, ending, oldSecretUntil: oldSecretUntil && oldSecretUntil > new Date() ? oldSecretUntil : null, lastStatus, lastAt };
}

/** The first address comes with a secret. A later one keeps it. It needs the password, because the numbers of people go there. */
async function save({ url, password }: { url: string; password: string }, me: Customer, visitor: Visitor): Promise<NewSecret> {
  const businessId = me.business.id;
  await countTry(WEBHOOK_LIMITS.change, businessId);
  await requirePassword(password, me, visitor);
  const secret = makeSecret();
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.webhook.createMany({ data: { businessId, url, secret: seal(secret, aboutWebhook(businessId)) }, skipDuplicates: true });
    if (count === 0) await tx.webhook.update({ where: { businessId }, data: { url, lastStatus: null, lastAt: null } });
    await logActivity({ action: "webhook.changed", userId: me.id, businessId, visitor }, tx);
    return { secret: count > 0 ? secret : null };
  });
}

/** A new secret. The one before it signs along for a day, so until then there is no other new one. */
async function changeSecret(password: string, me: Customer, visitor: Visitor): Promise<NewSecret> {
  const businessId = me.business.id;
  await countTry(WEBHOOK_LIMITS.change, businessId);
  const { secret: oldSecret, oldSecretUntil } = await find(me);
  if (oldSecretUntil && oldSecretUntil > new Date()) throw new AppError("SECRET_JUST_CHANGED");
  await requirePassword(password, me, visitor);
  const secret = makeSecret();
  await prisma.$transaction(async (tx) => {
    const data = { secret: seal(secret, aboutWebhook(businessId)), oldSecret, oldSecretUntil: new Date(Date.now() + DAY) };
    // Two changes at once: the second one would forget the secret the customer was just shown
    const { count } = await tx.webhook.updateMany({ where: { businessId, secret: oldSecret }, data });
    if (count === 0) throw new AppError("ALREADY_EXISTS");
    await logActivity({ action: "webhook.secret", userId: me.id, businessId, visitor }, tx);
  });
  return { secret };
}

/** Sends a test message right now and says how the customer's server answered. */
async function test(me: Customer) {
  await countTry(WEBHOOK_LIMITS.test, me.business.id);
  return { status: await bringTest(await find(me)) };
}

/** Messages that were still waiting go with it. */
async function remove(me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.webhook.deleteMany({ where: { businessId } });
    if (count === 0) throw new AppError("NOT_FOUND");
    await logActivity({ action: "webhook.removed", userId: me.id, businessId, visitor }, tx);
  });
}

export const WebhookService = { get, save, changeSecret, test, remove };
