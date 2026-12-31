import { Prisma } from "../../../generated/prisma/client.js";

/** What customers paid for since a moment: every SMS that went out and every call somebody picked up. One row for each. */
export const soldSince = (from: Date) => Prisma.sql`(
  SELECT "businessId", "claimedAt", parts AS sms, 0 AS calls, price, cost FROM sms
  WHERE status = 'SENT' AND NOT "isTest" AND "claimedAt" >= ${from}
  UNION ALL
  SELECT "businessId", "claimedAt", 0 AS sms, 1 AS calls, price, cost FROM calls
  WHERE status = 'ANSWERED' AND NOT "isTest" AND "claimedAt" >= ${from}
) AS sold`;
