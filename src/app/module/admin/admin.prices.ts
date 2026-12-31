import type { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { startOfDhakaDay } from "../../lib/daytime.js";
import { OWN_PRICE, plannedRate, SERVICES, usualRate, type Rate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import { requirePassword } from "../account/account.password.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import type { PriceView } from "./admin.interface.js";
import { ADMIN_LIMITS } from "./admin.limits.js";
import type { PricesInput } from "./admin.validation.js";

const DAY = 86_400_000;

/** 0.3 as 0.30 and 0.2875 as it is */
const buyText = (buy: Prisma.Decimal) => buy.toFixed(Math.max(2, buy.decimalPlaces()));
const viewOf = ({ sell, buy }: Rate) => ({ sell: sell.toFixed(2), buy: buyText(buy) });

const get = (): Promise<PriceView[]> =>
  Promise.all(
    SERVICES.map(async (service) => {
      const [now, next] = await Promise.all([usualRate(service), plannedRate(service)]);
      return { service, now: viewOf(now), next: next && { ...viewOf(next), startsAt: next.startsAt } };
    }),
  );

/** New prices start at midnight in Bangladesh, never in the middle of a day. Saving again before that replaces them. */
async function save({ password, ...rates }: PricesInput, admin: Me, visitor: Visitor) {
  await countTry(ADMIN_LIMITS.change, admin.id);
  await requirePassword(password, admin, visitor);
  // A price we agreed on with someone would stay as it is, and we would lose money on everything they send
  const isTooLow = SERVICES.map((service) => ({ [OWN_PRICE[service]]: { lt: rates[service].buy } }));
  if ((await prisma.business.count({ where: { OR: isTooLow } })) > 0) throw new AppError("OWN_PRICE_TOO_LOW");
  const startsAt = startOfDhakaDay(new Date(Date.now() + DAY));
  await prisma.$transaction(async (tx) => {
    await tx.price.deleteMany({ where: { startsAt: { gt: new Date() } } });
    await tx.price.createMany({ data: SERVICES.map((service) => ({ service, ...rates[service], startsAt })) });
    const note = SERVICES.map((service) => `${service} ${rates[service].sell} (${rates[service].buy})`).join(", ");
    await logActivity({ action: "price.changed", userId: admin.id, note, visitor }, tx);
  });
}

export const PriceService = { get, save };
