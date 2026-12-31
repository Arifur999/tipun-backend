import { Prisma } from "../../../generated/prisma/client.js";
import { soldPerMonth } from "../../lib/sales.js";
import type { Customer } from "../auth/auth.interface.js";
import { latestOf } from "../overview/overview.latest.js";
import type { KeyReport } from "./apikey.interface.js";
import { ApiKeyService } from "./apikey.service.js";

const LATEST = 20;

/** What one key did, so a software company can send its client a bill. */
async function get(id: string, me: Customer): Promise<KeyReport> {
  await ApiKeyService.get(id, me);
  const businessId = me.business.id;
  const [months, latest] = await Promise.all([
    soldPerMonth(Prisma.sql`WHERE "businessId" = ${businessId}::uuid AND "apiKeyId" = ${id}::uuid`),
    latestOf({ businessId, apiKeyId: id }, LATEST),
  ]);
  return { months: months.map(({ time, sms, calls, sales }) => ({ month: time, sms, calls, spent: sales.toFixed(2) })), latest };
}

export const KeyReportService = { get };
