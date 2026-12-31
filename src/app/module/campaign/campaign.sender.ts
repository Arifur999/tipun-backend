import type { Sms } from "../../../generated/prisma/client.js";
import { isDaytime } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { giveUpOnStuck, handOver } from "../sms/sms.send.js";
import { RunService } from "./campaign.run.js";

/** In one round. With a round about every second this is as fast as suppliers here take them. */
const CUSTOMERS = 10;
const PER_CAMPAIGN = 50;

/**
 * Whose turn it is: one campaign for each customer, picked by chance. A customer with many or huge campaigns
 * does not make the others wait, and a small campaign does not have to wait for a huge one of the same customer.
 */
const findDue = (now: Date) => prisma.$queryRaw<{ id: string; businessId: string }[]>`
  SELECT * FROM (
    SELECT DISTINCT ON ("businessId") id, "businessId" FROM campaigns
    WHERE status = 'ACTIVE' AND "settledAt" IS NULL AND "startAt" <= ${now}
      AND EXISTS (SELECT 1 FROM sms WHERE "campaignId" = campaigns.id AND status = 'QUEUED')
    ORDER BY "businessId", random()
  ) due ORDER BY random() LIMIT ${CUSTOMERS}`;

/** Takes the next SMS of a campaign. Two servers never get the same one, because each skips what the other holds. */
const claim = (campaignId: string) => prisma.$queryRaw<Sms[]>`
  UPDATE sms SET status = 'SENDING', "claimedAt" = now() WHERE id IN (
    SELECT id FROM sms WHERE "campaignId" = ${campaignId}::uuid AND status = 'QUEUED' ORDER BY id LIMIT ${PER_CAMPAIGN} FOR UPDATE SKIP LOCKED
  ) RETURNING *`;

async function sendNext({ id, businessId }: { id: string; businessId: string }) {
  const claimed = await claim(id);
  // Someone may have asked to stop after the campaign started
  const stopped = await prisma.stoppedNumber.findMany({ where: { businessId, phone: { in: claimed.map(({ phone }) => phone) } }, select: { phone: true } });
  const quiet = new Set(stopped.map(({ phone }) => phone));
  const skipped = claimed.filter(({ phone }) => quiet.has(phone)).map((sms) => sms.id);
  await prisma.sms.updateMany({ where: { id: { in: skipped }, status: "SENDING" }, data: { status: "STOPPED" } });
  await Promise.all(claimed.filter(({ phone }) => !quiet.has(phone)).map((sms) => handOver(sms, { mayWait: true })));
}

/** One round: sends the next SMS of the campaigns whose turn it is, then closes the ones that are done. */
export async function sendDue(now = new Date()) {
  await giveUpOnStuck();
  if (isDaytime(now)) await Promise.all((await findDue(now)).map(sendNext));
  await RunService.settleAll();
}
