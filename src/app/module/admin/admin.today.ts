import { Prisma, type BusinessKind } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { callsAreOn } from "../../lib/call.js";
import { startOfDhakaDay } from "../../lib/daytime.js";
import { WORK_KINDS, type Work } from "../../lib/messages.js";
import { changePlatform, readPlatform } from "../../lib/platform.js";
import { usualRate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import { soldPerDay, soldSince } from "../../lib/sales.js";
import { requirePassword } from "../account/account.password.js";
import { whatWaits as areas } from "../area/area.review.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { signupsAreFull } from "../auth/auth.signup.js";
import { whatWaits as payouts } from "../wallet/wallet.payout.review.js";
import { closedWithMoney } from "../wallet/wallet.payout.js";
import { RechargeReview } from "../wallet/wallet.review.js";
import { whatWaits as voices } from "../voice/voice.review.js";
import { whatWaits as watched } from "../watch/watch.review.js";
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

async function campaigns() {
  const { _count, _max } = await prisma.campaign.aggregate({ where: { status: "REVIEW" }, _count: true, _max: { updatedAt: true } });
  return { count: _count, newest: _max.updatedAt };
}

async function kyc() {
  const { _count, _max } = await prisma.kycCheck.aggregate({ where: { status: "WAITING" }, _count: true, _max: { submittedAt: true } });
  return { count: _count, newest: _max.submittedAt };
}

interface Waiting {
  count: number;
  /** When the last one of them came */
  newest: Date | null;
}

const WAITING: Record<Work, () => Promise<Waiting>> = {
  ...{ kyc, campaigns, voices, watched, areas, payouts, recharges: RechargeReview.whatWaits },
  // When their money came is not written down in one place
  owed: async () => ({ count: (await closedWithMoney()).length, newest: null }),
};

/** Everything only one of us can decide */
export async function whatWaits() {
  const waiting = await Promise.all(WORK_KINDS.map(async (kind) => [kind, await WAITING[kind]()] as const));
  return Object.fromEntries(waiting) as Record<Work, Waiting>;
}

/** The same for the first page of the panel: only how many */
async function whatToLookAt(): Promise<TodayView["waiting"]> {
  const [waiting, oldest] = await Promise.all([whatWaits(), prisma.kycCheck.aggregate({ where: { status: "WAITING" }, _min: { submittedAt: true } })]);
  const counts = Object.fromEntries(WORK_KINDS.map((kind) => [kind, waiting[kind].count])) as Record<Work, number>;
  return { ...counts, oldestKyc: oldest._min.submittedAt };
}

async function get(): Promise<TodayView> {
  const [platform, days, top, waiting, signupsFull, sms, brandSms, call, brands] = await Promise.all([
    readPlatform(),
    lastDays(),
    spentMostToday(),
    whatToLookAt(),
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
