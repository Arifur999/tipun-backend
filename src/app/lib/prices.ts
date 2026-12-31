import { PaidService, Prisma } from "../../generated/prisma/client.js";
import { prisma, type Tx } from "./prisma.js";

export interface Rate {
  /** What the customer pays, in taka */
  sell: Prisma.Decimal;
  /** What we pay the supplier */
  buy: Prisma.Decimal;
}

const rate = (sell: string, buy = "0"): Rate => ({ sell: new Prisma.Decimal(sell), buy: new Prisma.Decimal(buy) });

/** Draft prices, until a Super Admin saves the first real ones */
const FIRST: Record<PaidService, Rate> = { SMS: rate("0.40"), BRAND_SMS: rate("0.65"), CALL_MINUTE: rate("0.60") };

export const SERVICES = Object.values(PaidService);

/** Where a customer keeps the price we agreed on with them */
export const OWN_PRICE = { SMS: "smsPrice", BRAND_SMS: "brandPrice", CALL_MINUTE: "callPrice" } as const satisfies Record<PaidService, string>;

/** The usual price at a moment. The newest one that has started counts. */
export async function usualRate(service: PaidService, at = new Date(), db: Tx = prisma): Promise<Rate> {
  const price = await db.price.findFirst({ where: { service, startsAt: { lte: at } }, orderBy: [{ startsAt: "desc" }, { id: "desc" }] });
  return price ?? FIRST[service];
}

/** The usual price that starts later, or null */
export const plannedRate = (service: PaidService) =>
  prisma.price.findFirst({ where: { service, startsAt: { gt: new Date() } }, orderBy: [{ startsAt: "asc" }, { id: "desc" }] });

/** The least we may sell a service for: what we pay for it now, or from the next change of prices on if that is more. */
export async function lowestPrice(service: PaidService) {
  const [now, next] = await Promise.all([usualRate(service), plannedRate(service)]);
  return next?.buy.greaterThan(now.buy) ? next.buy : now.buy;
}

/** What a service costs this customer now: the price we agreed on with them, or else the usual one. */
export async function rateFor(businessId: string, service: PaidService): Promise<Rate> {
  const [usual, business] = await Promise.all([
    usualRate(service),
    prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { smsPrice: true, brandPrice: true, callPrice: true } }),
  ]);
  return { sell: business[OWN_PRICE[service]] ?? usual.sell, buy: usual.buy };
}
