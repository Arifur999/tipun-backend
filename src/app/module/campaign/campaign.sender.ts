import type { Sms } from "../../../generated/prisma/client.js";
import { isDaytime } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { giveUpOnStuck, handOver } from "../sms/sms.send.js";
import { RunService } from "./campaign.run.js";

/** In one round. With a round about every second this is as fast as suppliers here take them. */
const CAMPAIGNS = 10;
const PER_CAMPAIGN = 50;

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
  await Promise.all(claimed.filter(({ phone }) => !quiet.has(phone)).map(handOver));
}

/** One round: sends the next SMS of every campaign that is due, then closes the ones that are done. */
export async function sendDue(now = new Date()) {
  await giveUpOnStuck(now);
  if (isDaytime(now)) {
    const due = await prisma.campaign.findMany({
      where: { status: "ACTIVE", settledAt: null, startAt: { lte: now }, messages: { some: { status: "QUEUED" } } },
      select: { id: true, businessId: true },
      orderBy: { startAt: "asc" },
      take: CAMPAIGNS,
    });
    await Promise.all(due.map(sendNext));
  }
  await RunService.settleAll();
}
