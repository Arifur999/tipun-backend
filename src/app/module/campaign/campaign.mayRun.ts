import { Prisma } from "../../../generated/prisma/client.js";

/**
 * Nothing of a campaign goes out while it is paused, or while its owner or a Super Admin has stopped the sending. Asked twice:
 * when we pick whose turn it is, and again when we take the messages, because a moment lies between the two.
 */
export const MAY_RUN = Prisma.sql`campaigns.status = 'ACTIVE' AND campaigns."settledAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM platform WHERE "stoppedAt" IS NOT NULL)
  AND EXISTS (SELECT 1 FROM businesses WHERE businesses.id = campaigns."businessId" AND "stoppedAt" IS NULL AND "suspendedAt" IS NULL AND "heldAt" IS NULL)`;

export const mayStillRun = (campaignId: string) => Prisma.sql`EXISTS (SELECT 1 FROM campaigns WHERE campaigns.id = ${campaignId}::uuid AND ${MAY_RUN})`;
