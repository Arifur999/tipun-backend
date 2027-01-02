import { randomUUID } from "node:crypto";
import type { Webhook, WebhookEvent } from "../../../generated/prisma/client.js";
import { inBackground } from "../../lib/background.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { surely } from "../../lib/surely.js";
import { logger } from "../../shared/logger.js";
import { unseal } from "../../utils/seal.js";
import { bring, isFine } from "./webhook.request.js";

/** Minutes until the next try. Together a bit less than a day, then we stop. */
const WAITS = [1, 5, 30, 120, 360, 720];
/** A claimed message comes up again after so long, in case the server stopped while it brought it */
export const CLAIM_MINUTES = 5;
/** One round takes this many messages of a customer */
const PER_CUSTOMER = 20;
/** So many customers at the same time, so slow servers cannot use up all our connections */
const CUSTOMERS = 100;

export type EventName = "sms.sent" | "sms.failed" | "sms.reply" | "call.ended" | "webhook.test";

export const aboutWebhook = (businessId: string) => `webhook:${businessId}`;

const writeBody = (event: EventName, details: object) => JSON.stringify({ event, ...details, at: new Date().toISOString() });

/** Puts a message for the customer's server in line, when they want to hear from us. Pass the transaction of whatever the message is about. */
export async function tell(tx: Tx, businessId: string, event: EventName, details: object) {
  // Held until the end, or a customer who removes the webhook at this moment would undo whatever the message is about
  const [webhook] = await tx.$queryRaw<unknown[]>`SELECT 1 FROM webhooks WHERE "businessId" = ${businessId}::uuid FOR KEY SHARE`;
  if (webhook) await tx.webhookEvent.create({ data: { businessId, body: writeBody(event, details) } });
}

function secretsOf({ businessId, secret, oldSecret, oldSecretUntil }: Webhook) {
  const secrets = oldSecret && oldSecretUntil && oldSecretUntil > new Date() ? [secret, oldSecret] : [secret];
  return secrets.map((sealed) => unseal(sealed, aboutWebhook(businessId)));
}

/** Sends one message right now and remembers how the server answered. */
async function bringTo(webhook: Webhook, { id, body }: Pick<WebhookEvent, "id" | "body">) {
  const status = await bring({ url: webhook.url, secrets: secretsOf(webhook), id, body });
  const lastly = { where: { businessId: webhook.businessId }, data: { lastStatus: status, lastAt: new Date() } };
  // Their server has it already. An error here must not make anyone bring it a second time.
  await prisma.webhook.updateMany(lastly).catch((error: unknown) => logger.error("The answer of a webhook could not be written down", error));
  return status;
}

export const bringTest = (webhook: Webhook) => bringTo(webhook, { id: randomUUID(), body: writeBody("webhook.test", {}) });

/** Takes the next messages and moves their turn, so another server does not send the same ones and a crash only delays them. */
const claim = (businessId: string) => prisma.$queryRaw<WebhookEvent[]>`
  UPDATE webhook_events SET attempts = attempts + 1, "nextAt" = now() + ${CLAIM_MINUTES}::int * interval '1 minute' WHERE id IN (
    SELECT id FROM webhook_events WHERE "businessId" = ${businessId}::uuid AND status = 'WAITING' AND "nextAt" <= now()
    ORDER BY id LIMIT ${PER_CUSTOMER} FOR UPDATE SKIP LOCKED
  ) RETURNING *`;

async function deliver(webhook: Webhook, event: WebhookEvent) {
  const status = await bringTo(webhook, event).catch((error: unknown) => {
    logger.error(`Webhook message ${event.id} could not be sent`, error);
    return null;
  });
  const wait = WAITS[event.attempts - 1];
  const after = isFine(status)
    ? { status: "DELIVERED" as const }
    : wait === undefined
      ? { status: "FAILED" as const }
      : { nextAt: new Date(Date.now() + wait * 60_000) };
  await surely(`Webhook message ${event.id}`, () => prisma.webhookEvent.updateMany({ where: { id: event.id }, data: { ...after, lastStatus: status } }));
}

/** Customers whose server is being called right now. A slow one makes only its own messages wait. */
const busy = new Set<string>();

async function deliverTo(businessId: string) {
  busy.add(businessId);
  try {
    const events = await claim(businessId);
    const webhook = await prisma.webhook.findUnique({ where: { businessId } });
    if (webhook) await Promise.all(events.map((event) => deliver(webhook, event)));
  } finally {
    busy.delete(businessId);
  }
}

/** One round: starts bringing what is due and does not wait for the answers. */
export async function deliverDue() {
  // One look per customer, however many messages wait there
  const due = await prisma.webhook.findMany({
    where: { businessId: { notIn: [...busy] }, events: { some: { status: "WAITING", nextAt: { lte: new Date() } } } },
    select: { businessId: true },
    take: Math.max(0, CUSTOMERS - busy.size),
  });
  for (const { businessId } of due) inBackground("Telling a webhook", () => deliverTo(businessId));
}
