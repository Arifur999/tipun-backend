import { Prisma, type PaidService } from "../../generated/prisma/client.js";
import { prisma, type Tx } from "./prisma.js";

export interface Rate {
  /** What the customer pays, in taka */
  sell: Prisma.Decimal;
  /** What we pay the supplier */
  buy: Prisma.Decimal;
}

const rate = (sell: string, buy = "0"): Rate => ({ sell: new Prisma.Decimal(sell), buy: new Prisma.Decimal(buy) });

/** Draft prices, until a Super Admin saves the first real ones */
const FIRST: Record<PaidService, Rate> = { SMS: rate("0.40"), CALL_MINUTE: rate("0.60") };

/** The usual price at a moment. The newest one that has started counts. */
export async function usualRate(service: PaidService, at = new Date(), db: Tx = prisma): Promise<Rate> {
  const price = await db.price.findFirst({ where: { service, startsAt: { lte: at } }, orderBy: [{ startsAt: "desc" }, { id: "desc" }] });
  return price ?? FIRST[service];
}

/** The usual price that starts later, or null */
export const plannedRate = (service: PaidService) =>
  prisma.price.findFirst({ where: { service, startsAt: { gt: new Date() } }, orderBy: [{ startsAt: "asc" }, { id: "desc" }] });

/** The least we may sell an SMS for: what we pay for it now, or from the next change of prices on if that is more. */
export async function lowestSmsPrice() {
  const [now, next] = await Promise.all([usualRate("SMS"), plannedRate("SMS")]);
  return next?.buy.greaterThan(now.buy) ? next.buy : now.buy;
}

/** What one minute of calling costs every customer now */
export const callRate = () => usualRate("CALL_MINUTE");

/** What one SMS costs this customer now: the price we agreed on with them, or else the usual one. */
export async function smsRate(businessId: string): Promise<Rate> {
  const [usual, { smsPrice }] = await Promise.all([
    usualRate("SMS"),
    prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { smsPrice: true } }),
  ]);
  return { sell: smsPrice ?? usual.sell, buy: usual.buy };
}
