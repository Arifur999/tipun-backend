import type { Sms } from "../../../generated/prisma/client.js";
import { isDaytime, startOfDhakaDay } from "../../lib/daytime.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { DAILY_SMS, roomToday } from "../kyc/kyc.level.js";
import { giveUpOnStuck, handOver } from "../sms/sms.send.js";
import { RunService } from "./campaign.run.js";

/** In one round. With a round about every second this is as fast as suppliers here take them. */
const CUSTOMERS = 10;
const PER_CAMPAIGN = 50;
const HOUR = 3_600_000;

interface Due {
  id: string;
  businessId: string;
  /** Hours until who did not answer gets a call, or null */
  callAfter: number | null;
}

/**
 * Whose turn it is: one campaign for each customer, picked by chance. A customer with many or huge campaigns
 * does not make the others wait, and a small campaign does not have to wait for a huge one of the same customer.
 * Campaigns wait while their owner, or a Super Admin, has stopped the sending, and until tomorrow when the owner sent all they may today.
 */
const findDue = (now: Date) => prisma.$queryRaw<Due[]>`
  SELECT * FROM (
    SELECT DISTINCT ON ("businessId") id, "businessId", "callAfter" FROM campaigns
    WHERE status = 'ACTIVE' AND "settledAt" IS NULL AND "startAt" <= ${now}
      AND NOT EXISTS (SELECT 1 FROM platform WHERE "stoppedAt" IS NOT NULL)
      AND EXISTS (
        SELECT 1 FROM businesses WHERE businesses.id = campaigns."businessId" AND "stoppedAt" IS NULL AND "suspendedAt" IS NULL AND "heldAt" IS NULL AND (level = 'FULL' OR ${DAILY_SMS} > (
          SELECT COALESCE(SUM(parts), 0) FROM sms
          WHERE sms."businessId" = businesses.id AND NOT "isTest" AND "claimedAt" >= ${startOfDhakaDay()} AND sms.status IN ('SENDING', 'SENT')
        )))
      AND EXISTS (SELECT 1 FROM sms WHERE "campaignId" = campaigns.id AND status = 'QUEUED')
    ORDER BY "businessId", random()
  ) due ORDER BY random() LIMIT ${CUSTOMERS}`;

/** Takes the next SMS of a campaign, as long as there is room for today. Two servers never get the same one, because each skips what the other holds. */
const claim = (tx: Tx, campaignId: string, room: number | null) => tx.$queryRaw<Sms[]>`
  UPDATE sms SET status = 'SENDING', "claimedAt" = now() WHERE id IN (
    SELECT id FROM (
      SELECT id, SUM(parts) OVER (ORDER BY id) AS total FROM (
        SELECT id, parts FROM sms WHERE "campaignId" = ${campaignId}::uuid AND status = 'QUEUED' ORDER BY id LIMIT ${PER_CAMPAIGN} FOR UPDATE SKIP LOCKED
      ) next
    ) counted WHERE ${room}::int IS NULL OR total <= ${room}::int
  ) RETURNING *`;

/** From now on it is known when these people get a call, if they do not answer before that. */
const planCalls = (tx: Tx, messages: Sms[], hours: number) =>
  tx.call.updateMany({
    where: { smsId: { in: messages.map(({ id }) => id) }, status: "QUEUED" },
    data: { callAt: new Date(Date.now() + hours * HOUR) },
  });

/**
 * Holds a customer with a daily limit for a moment, so their API and a second server cannot use the same room of today.
 * The calls are planned together with the claim: one without a time would wait forever, and its campaign would never end.
 */
const claimForToday = ({ id, businessId, callAfter }: Due) =>
  prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM businesses WHERE id = ${businessId}::uuid AND level <> 'FULL' FOR UPDATE`;
    const claimed = await claim(tx, id, await roomToday(businessId, tx));
    if (callAfter) await planCalls(tx, claimed, callAfter);
    return claimed;
  });

async function sendNext(due: Due) {
  const { businessId } = due;
  const claimed = await claimForToday(due);
  // Someone may have asked to stop after the campaign started
  const stopped = await prisma.stoppedNumber.findMany({ where: { businessId, phone: { in: claimed.map(({ phone }) => phone) } }, select: { phone: true } });
  const quiet = new Set(stopped.map(({ phone }) => phone));
  const skipped = claimed.filter(({ phone }) => quiet.has(phone)).map((sms) => sms.id);
  await prisma.sms.updateMany({ where: { id: { in: skipped }, status: "SENDING" }, data: { status: "STOPPED" } });
  await prisma.call.updateMany({ where: { smsId: { in: skipped }, status: "QUEUED" }, data: { status: "STOPPED" } });
  await Promise.all(claimed.filter(({ phone }) => !quiet.has(phone)).map((sms) => handOver(sms, { mayWait: true })));
}

/** One round: sends the next SMS of the campaigns whose turn it is, then closes the ones that are done. */
export async function sendDue(now = new Date()) {
  await giveUpOnStuck();
  if (isDaytime(now)) await Promise.all((await findDue(now)).map(sendNext));
  await RunService.settleAll();
}
