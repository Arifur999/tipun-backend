import { Prisma, type BusinessKind } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { callsAreOn } from "../../lib/call.js";
import { dhakaDay, startOfDhakaDay } from "../../lib/daytime.js";
import { changePlatform, readPlatform } from "../../lib/platform.js";
import { callRate, usualRate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import { requirePassword } from "../account/account.password.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { RechargeReview } from "../wallet/wallet.review.js";
import { countWaiting as countVoices } from "../voice/voice.review.js";
import { soldSince } from "./admin.sales.js";
import type { DayView, TodayView } from "./admin.interface.js";

const DAY = 86_400_000;
const DAYS = 7;

interface DayRow {
  day: string;
  sms: number;
  calls: number;
  sales: Prisma.Decimal;
  cost: Prisma.Decimal;
}

/** What customers spent and what it cost us, for each of the last seven days in Bangladesh. */
async function lastDays(): Promise<DayView[]> {
  const days = Array.from({ length: DAYS }, (_, index) => dhakaDay(new Date(Date.now() - (DAYS - 1 - index) * DAY)));
  const from = startOfDhakaDay(new Date(Date.now() - (DAYS - 1) * DAY));
  const rows = await prisma.$queryRaw<DayRow[]>`
    SELECT to_char("claimedAt" AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS day, SUM(sms)::int AS sms, SUM(calls)::int AS calls, SUM(price) AS sales, SUM(cost) AS cost
    FROM ${soldSince(from)} GROUP BY 1`;
  return days.map((day) => {
    const row = rows.find((one) => one.day === day);
    const [sales, cost] = [new Prisma.Decimal(row?.sales ?? 0), new Prisma.Decimal(row?.cost ?? 0)];
    return { day, sms: row?.sms ?? 0, calls: row?.calls ?? 0, sales: sales.toFixed(2), cost: cost.toFixed(2), profit: sales.minus(cost).toFixed(2) };
  });
}

const spentMostToday = async (): Promise<TodayView["top"]> => {
  const rows = await prisma.$queryRaw<{ id: string; name: string; kind: BusinessKind; spent: Prisma.Decimal }[]>`
    SELECT businesses.id, name, kind, SUM(price) AS spent FROM ${soldSince(startOfDhakaDay())} JOIN businesses ON businesses.id = "businessId"
    GROUP BY businesses.id ORDER BY spent DESC, businesses.id LIMIT 3`;
  return rows.map(({ spent, ...business }) => ({ ...business, spent: new Prisma.Decimal(spent).toFixed(2) }));
};

async function whatWaits(): Promise<TodayView["waiting"]> {
  const [kyc, campaigns, recharges, voices] = await Promise.all([
    prisma.kycCheck.aggregate({ where: { status: "WAITING" }, _count: true, _min: { submittedAt: true } }),
    prisma.campaign.count({ where: { status: "REVIEW" } }),
    RechargeReview.countWaiting(),
    countVoices(),
  ]);
  return { kyc: kyc._count, oldestKyc: kyc._min.submittedAt, campaigns, recharges, voices };
}

async function get(): Promise<TodayView> {
  const [platform, days, top, waiting, sms, call] = await Promise.all([
    readPlatform(),
    lastDays(),
    spentMostToday(),
    whatWaits(),
    usualRate("SMS"),
    callRate(),
  ]);
  return { stoppedAt: platform.stoppedAt, days, costUnknown: sms.buy.isZero() || (callsAreOn && call.buy.isZero()), top, waiting };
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
