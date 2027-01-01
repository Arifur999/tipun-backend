import { Prisma, type BusinessKind } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { callsAreOn } from "../../lib/call.js";
import { startOfDhakaDay } from "../../lib/daytime.js";
import { changePlatform, readPlatform } from "../../lib/platform.js";
import { usualRate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import { soldPerDay, soldSince } from "../../lib/sales.js";
import { requirePassword } from "../account/account.password.js";
import { countWaiting as countAreas } from "../area/area.review.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { signupsAreFull } from "../auth/auth.signup.js";
import { countWaiting as countPayouts } from "../wallet/wallet.payout.review.js";
import { RechargeReview } from "../wallet/wallet.review.js";
import { countWaiting as countVoices } from "../voice/voice.review.js";
import { countWatched } from "../watch/watch.review.js";
import type { DayView, TodayView } from "./admin.interface.js";

/** What customers spent and what it cost us, for each of the last seven days in Bangladesh. */
const lastDays = async (): Promise<DayView[]> =>
  (await soldPerDay()).map(({ time, sms, calls, sales, cost }) => ({
    ...{ day: time, sms, calls },
    sales: sales.toFixed(2),
    cost: cost.toFixed(2),
    profit: sales.minus(cost).toFixed(2),
  }));

const spentMostToday = async (): Promise<TodayView["top"]> => {
  const rows = await prisma.$queryRaw<{ id: string; name: string; kind: BusinessKind; spent: Prisma.Decimal }[]>`
    SELECT businesses.id, name, kind, SUM(price) AS spent FROM ${soldSince(startOfDhakaDay())} JOIN businesses ON businesses.id = "businessId"
    GROUP BY businesses.id ORDER BY spent DESC, businesses.id LIMIT 3`;
  return rows.map(({ spent, ...business }) => ({ ...business, spent: new Prisma.Decimal(spent).toFixed(2) }));
};

/** Everything only one of us can decide */
export async function whatWaits(): Promise<TodayView["waiting"]> {
  const [kyc, campaigns, recharges, voices, watched, areas, payouts] = await Promise.all([
    prisma.kycCheck.aggregate({ where: { status: "WAITING" }, _count: true, _min: { submittedAt: true } }),
    prisma.campaign.count({ where: { status: "REVIEW" } }),
    RechargeReview.countWaiting(),
    countVoices(),
    countWatched(),
    countAreas(),
    countPayouts(),
  ]);
  return { kyc: kyc._count, oldestKyc: kyc._min.submittedAt, campaigns, recharges, voices, watched, areas, payouts };
}

async function get(): Promise<TodayView> {
  const [platform, days, top, waiting, signupsFull, sms, brandSms, call, brands] = await Promise.all([
    readPlatform(),
    lastDays(),
    spentMostToday(),
    whatWaits(),
    signupsAreFull(),
    usualRate("SMS"),
    usualRate("BRAND_SMS"),
    usualRate("CALL_MINUTE"),
    prisma.business.count({ where: { senderName: { not: null } } }),
  ]);
  const costUnknown = sms.buy.isZero() || (brands > 0 && brandSms.buy.isZero()) || (callsAreOn && call.buy.isZero());
  return { stoppedAt: platform.stoppedAt, days, costUnknown, top, waiting, signupsFull };
}

/** Nothing of any customer goes out from this moment on. Our own SMS, such as login codes, still do. No password: this has to work in a second. */
const stopAll = (admin: Me, visitor: Visitor) =>
  prisma.$transaction(async (tx) => {
    if ((await readPlatform(tx)).stoppedAt) return;
    await changePlatform(tx, { stoppedAt: new Date() });
    await logActivity({ action: "platform.stopped", userId: admin.id, visitor }, tx);
  });

async function allowAll(password: string, admin: Me, visitor: Visitor) {
  await requirePassword(password, admin, visitor);
  await prisma.$transaction(async (tx) => {
    if (!(await readPlatform(tx)).stoppedAt) throw new AppError("ALREADY_DONE");
    await changePlatform(tx, { stoppedAt: null });
    await logActivity({ action: "platform.allowed", userId: admin.id, visitor }, tx);
  });
}

export const TodayService = { get, stopAll, allowAll };
