import { Prisma, type Call } from "../../../generated/prisma/client.js";
import { isDaytime } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { giveUpOnLost, placeCall, soundOf } from "../call/call.send.js";

/** In one round. Phone lines are few, so a round takes less than one for SMS. */
const CUSTOMERS = 10;
const PER_CAMPAIGN = 20;

interface Due {
  id: string;
  businessId: string;
  voiceId: string | null;
}

/** A call comes after its SMS, never before it. An SMS goes back in line when the supplier is busy, and gets a new time for the call when it leaves. */
const isDue = (now: Date) => Prisma.sql`calls.status = 'QUEUED' AND "callAt" <= ${now}
  AND NOT EXISTS (SELECT 1 FROM sms WHERE sms.id = calls."smsId" AND sms.status IN ('QUEUED', 'SENDING'))`;

/** Like the SMS: one campaign for each customer, picked by chance, and nothing while someone has stopped the sending. */
const findDue = (now: Date) => prisma.$queryRaw<Due[]>`
  SELECT * FROM (
    SELECT DISTINCT ON ("businessId") id, "businessId", "voiceId" FROM campaigns
    WHERE status = 'ACTIVE' AND "settledAt" IS NULL AND "callAfter" IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM platform WHERE "stoppedAt" IS NOT NULL)
      AND EXISTS (SELECT 1 FROM businesses WHERE businesses.id = campaigns."businessId" AND "stoppedAt" IS NULL AND "suspendedAt" IS NULL AND "heldAt" IS NULL)
      AND EXISTS (SELECT 1 FROM calls WHERE "campaignId" = campaigns.id AND ${isDue(now)})
    ORDER BY "businessId", random()
  ) due ORDER BY random() LIMIT ${CUSTOMERS}`;

/** Takes the next calls of a campaign. Two servers never get the same one, because each skips what the other holds. */
const claim = (campaignId: string, now: Date) => prisma.$queryRaw<Call[]>`
  UPDATE calls SET status = 'CALLING', "claimedAt" = now() WHERE id IN (
    SELECT id FROM calls WHERE "campaignId" = ${campaignId}::uuid AND ${isDue(now)}
    ORDER BY "callAt", id LIMIT ${PER_CAMPAIGN} FOR UPDATE SKIP LOCKED
  ) RETURNING *`;

async function callNext({ id, businessId, voiceId }: Due, now: Date) {
  const [claimed, sound] = [await claim(id, now), await soundOf(voiceId)];
  // Someone may have answered or asked to stop a moment ago
  const [answered, stopped] = await Promise.all([
    prisma.sms.findMany({ where: { id: { in: claimed.flatMap(({ smsId }) => smsId ?? []) }, reply: { not: null } }, select: { id: true } }),
    prisma.stoppedNumber.findMany({ where: { businessId, phone: { in: claimed.map(({ phone }) => phone) } }, select: { phone: true } }),
  ]);
  const [done, quiet] = [new Set(answered.map((sms) => sms.id)), new Set(stopped.map(({ phone }) => phone))];
  const skip = (call: Call, status: "NOT_NEEDED" | "STOPPED") => prisma.call.updateMany({ where: { id: call.id, status: "CALLING" }, data: { status } });
  await Promise.all(
    claimed.map((call) => {
      if (done.has(call.smsId ?? "")) return skip(call, "NOT_NEEDED");
      return quiet.has(call.phone) ? skip(call, "STOPPED") : placeCall(call, sound);
    }),
  );
}

/** One round: calls the next people of the campaigns whose turn it is. sendDue() closes a campaign when everyone is done. */
export async function callDue(now = new Date()) {
  await giveUpOnLost();
  if (isDaytime(now)) await Promise.all((await findDue(now)).map((due) => callNext(due, now)));
}
