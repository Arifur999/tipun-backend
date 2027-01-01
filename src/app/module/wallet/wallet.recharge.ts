import { env } from "../../../config/env.js";
import type { Language, Prisma, Recharge } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { isTaken } from "../../errorHelpers/databaseError.js";
import { logActivity } from "../../lib/activity.js";
import { smsText } from "../../lib/messages.js";
import { isTestPayment, payment, setTestResult, type PaymentResult } from "../../lib/payment.js";
import { prisma } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import { countTry } from "../../lib/throttle.js";
import { logger } from "../../shared/logger.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { requireVerified } from "../kyc/kyc.level.js";
import { makeShortCode } from "./wallet.code.js";
import type { RechargeDetail, RechargeView } from "./wallet.interface.js";
import { WALLET_LIMITS } from "./wallet.limits.js";
import { moveMoney } from "./wallet.money.js";
import type { RechargeInput } from "./wallet.validation.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A bank transfer nobody made does not stand in our list for ever. One that comes later can still be added. */
const BANK_DAYS = 14;
/** So long a payment company is asked about a recharge that failed or was cancelled, because someone may have paid after all */
const LATE_DAYS = 3;

const pageOf = (id: string, language: Language) => `${env.WEB_URL}${language === "en" ? "/en" : ""}/dashboard/recharge/${id}`;

export const viewOf = ({ id, code, amount, method, status, paidAmount, createdAt, settledAt }: Recharge): RechargeView => ({
  id,
  code,
  amount: amount.toFixed(2),
  method,
  status,
  paidAmount: paidAmount?.toFixed(2) ?? null,
  createdAt,
  settledAt,
});

/** Writes the recharge down as unpaid and says where to pay. The balance does not change yet. */
async function start({ amount, method, language }: RechargeInput, me: Customer, visitor: Visitor) {
  requireVerified(me.business);
  if (method === "BANK" && !env.BANK_ACCOUNT) throw new AppError("VALIDATION_FAILED");
  await countTry(WALLET_LIMITS.startRecharge, me.business.id);
  const recharge = await prisma.recharge.create({ data: { code: makeShortCode(), businessId: me.business.id, userId: me.id, amount, method } });
  await logActivity({ action: "recharge.started", userId: me.id, businessId: me.business.id, visitor });
  const returnUrl = pageOf(recharge.id, language);
  const { payUrl } = method === "BANK" ? { payUrl: returnUrl } : await payment.start(recharge, returnUrl);
  return { id: recharge.id, payUrl };
}

/**
 * Writes down how a payment ended. A paid one adds the money, and only the first caller can do that:
 * the customer coming back, the payment company's message and our own check may all arrive at once.
 */
async function settle(recharge: Recharge, result: PaymentResult) {
  try {
    await writeDown(recharge, result);
  } catch (error) {
    if (!isTaken(error)) throw error;
    // No `paidAmount`, or one of us could add the same money a second time
    logger.error(`The payment for recharge ${recharge.id} was already counted for another one. Nothing was added.`);
    await prisma.recharge.updateMany({ where: { id: recharge.id, status: "PENDING" }, data: { status: "FAILED", settledAt: new Date() } });
  }
}

async function writeDown(recharge: Recharge, result: PaymentResult) {
  if (result.state === "PENDING") return;
  if (result.state === "PAID" && !result.amount.equals(recharge.amount)) {
    const { count } = await prisma.recharge.updateMany({
      // A late one may be closed already. It opens again, or nobody would ever look at this money.
      where: { id: recharge.id, paidAmount: null, status: { not: "PAID" } },
      data: { paidAmount: result.amount, supplierRef: result.supplierRef, status: "PENDING", settledAt: null },
    });
    if (count > 0)
      logger.error(`Recharge ${recharge.id} is for ${recharge.amount.toFixed(2)} but ${result.amount.toFixed(2)} was paid. Someone has to look at it.`);
    return;
  }
  const isLate = await prisma.$transaction(async (tx) => {
    const changeFrom = async (status: Prisma.RechargeWhereInput["status"]) => {
      const supplierRef = result.state === "PAID" ? result.supplierRef : undefined;
      const { count } = await tx.recharge.updateMany({
        where: { id: recharge.id, status },
        data: { status: result.state, settledAt: new Date(), supplierRef },
      });
      return count > 0;
    };
    const wasOpen = await changeFrom("PENDING");
    if (result.state !== "PAID") return false;
    // A payment can still arrive after we gave up on it, so "paid" also wins over failed and cancelled
    const wasClosed = !wasOpen && (await changeFrom({ in: ["FAILED", "CANCELLED"] }));
    if (wasOpen || wasClosed)
      await moveMoney(tx, { businessId: recharge.businessId, kind: "RECHARGE", amount: recharge.amount, reference: `recharge:${recharge.id}` });
    return wasClosed;
  });
  // They were told that nothing was added
  if (isLate) await tellOwner(recharge.businessId, "SMS about a late payment", (language) => smsText.recharged(language, recharge.amount.toFixed(2)));
}

/** Asks the payment company. When it does not answer, the recharge stays as it is and is asked about again later. */
async function refresh(recharge: Recharge) {
  try {
    await settle(recharge, await payment.check(recharge));
  } catch (error) {
    logger.error(`Could not check recharge ${recharge.id}`, error);
  }
}

/** Too many looks in a row is no reason to hide the page. It then shows what we know already. */
async function mayAsk(me: Customer) {
  try {
    await countTry(WALLET_LIMITS.checkRecharge, me.business.id);
    return true;
  } catch (error) {
    if (error instanceof AppError) return false;
    throw error;
  }
}

const findMine = async (id: string, me: Customer) => {
  const recharge = await prisma.recharge.findUnique({ where: { id, businessId: me.business.id } });
  if (!recharge) throw new AppError("NOT_FOUND");
  return recharge;
};

const canStillCome = ({ method, status, paidAmount, createdAt }: Recharge) =>
  method !== "BANK" && !paidAmount && (status === "PENDING" || (status !== "PAID" && createdAt.getTime() > Date.now() - LATE_DAYS * DAY));

/** The payment company is asked first, also about one that was cancelled: people pay in one window and cancel in another. */
async function findFresh(id: string, me: Customer) {
  const recharge = await findMine(id, me);
  if (!canStillCome(recharge) || !(await mayAsk(me))) return recharge;
  await refresh(recharge);
  return findMine(id, me);
}

/** One recharge, right as soon as the customer comes back from paying. */
async function get(id: string, me: Customer): Promise<RechargeDetail> {
  const recharge = await findFresh(id, me);
  const waiting = recharge.status === "PENDING";
  return {
    ...viewOf(recharge),
    bankAccount: waiting && recharge.method === "BANK" ? (env.BANK_ACCOUNT ?? null) : null,
    waitsUntil: waiting && recharge.method === "BANK" ? new Date(recharge.createdAt.getTime() + BANK_DAYS * DAY) : null,
    testPayment: waiting && recharge.method !== "BANK" && isTestPayment,
  };
}

async function list(me: Customer, { take, skip }: Paging) {
  const where = { businessId: me.business.id };
  const [recharges, total] = await Promise.all([
    prisma.recharge.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.recharge.count({ where }),
  ]);
  return { recharges: recharges.map(viewOf), total };
}

/** For someone who picked the wrong way to pay. Money that comes in all the same is still added. */
async function cancel(id: string, me: Customer, visitor: Visitor) {
  await findFresh(id, me);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.recharge.updateMany({
      where: { id, status: "PENDING", paidAmount: null },
      data: { status: "CANCELLED", settledAt: new Date() },
    });
    if (count === 0) throw new AppError("ALREADY_DONE");
    await logActivity({ action: "recharge.closed", userId: me.id, businessId: me.business.id, visitor }, tx);
  });
}

/** The buttons on the test page. Without the test supplier this does not exist. */
async function pressTestButton(id: string, state: "PAID" | "FAILED" | "CANCELLED", me: Customer) {
  const recharge = await findMine(id, me);
  if (!isTestPayment || recharge.method === "BANK") throw new AppError("NOT_FOUND");
  setTestResult(recharge, state);
  await settle(recharge, await payment.check(recharge));
}

/**
 * Asks about payments nobody came back from: people pay and then close the browser.
 * After a day without money we stop waiting, but a late payment is still looked for once an hour until the third day.
 * Bank transfers wait for a person instead, see wallet.review.ts, but not for ever.
 */
async function checkUnfinished(now = Date.now()) {
  const before = (time: number) => ({ lt: new Date(now - time) });
  await prisma.recharge.updateMany({
    where: { method: "BANK", status: "PENDING", paidAmount: null, createdAt: before(BANK_DAYS * DAY) },
    data: { status: "CANCELLED", settledAt: new Date(now) },
  });
  const unfinished = await prisma.recharge.findMany({
    where: {
      method: { not: "BANK" },
      // One with another amount waits for a person
      paidAmount: null,
      createdAt: before(5 * MINUTE),
      OR: [
        { status: "PENDING" },
        { status: { in: ["CANCELLED", "FAILED"] }, createdAt: { gt: new Date(now - LATE_DAYS * DAY) }, OR: [{ checkedAt: null }, { checkedAt: before(HOUR) }] },
      ],
    },
    // The one that has waited longest for a look comes first, so nothing blocks the line
    orderBy: [{ checkedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: 200,
  });
  // Written down before asking, so one that always fails goes to the back as well
  await prisma.recharge.updateMany({ where: { id: { in: unfinished.map(({ id }) => id) } }, data: { checkedAt: new Date(now) } });
  for (const recharge of unfinished) {
    try {
      const result = await payment.check(recharge);
      const tooOld = recharge.createdAt.getTime() < now - DAY;
      await settle(recharge, result.state === "PENDING" && tooOld ? { state: "CANCELLED" } : result);
    } catch (error) {
      logger.error(`Could not check recharge ${recharge.id}`, error);
    }
  }
}

export const RechargeService = { start, settle, get, list, cancel, pressTestButton, checkUnfinished };
