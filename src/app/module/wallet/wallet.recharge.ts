import { randomInt } from "node:crypto";
import { env } from "../../../config/env.js";
import type { Language, Recharge } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { isTestPayment, payment, setTestResult, type PaymentResult } from "../../lib/payment.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import { logger } from "../../shared/logger.js";
import type { Paging } from "../../shared/paging.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import type { RechargeDetail, RechargeView } from "./wallet.interface.js";
import { WALLET_LIMITS } from "./wallet.limits.js";
import { moveMoney } from "./wallet.money.js";
import type { RechargeInput } from "./wallet.validation.js";

const MINUTE = 60_000;

/** No 0, O, 1, I or L: people read this code out on the phone and copy it onto a bank slip. */
const CODE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const makeRechargeCode = () => Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");

const pageOf = (id: string, language: Language) => `${env.WEB_URL}${language === "en" ? "/en" : ""}/dashboard/recharge/${id}`;

const viewOf = ({ id, code, amount, method, status, createdAt, settledAt }: Recharge): RechargeView => ({
  id,
  code,
  amount: amount.toFixed(2),
  method,
  status,
  createdAt,
  settledAt,
});

/** Writes the recharge down as unpaid and says where to pay. The balance does not change yet. */
async function start({ amount, method, language }: RechargeInput, me: Customer, visitor: Visitor) {
  if (method === "BANK" && !env.BANK_ACCOUNT) throw new AppError("VALIDATION_FAILED");
  await countTry(WALLET_LIMITS.startRecharge, me.business.id);
  const recharge = await prisma.recharge.create({ data: { code: makeRechargeCode(), businessId: me.business.id, userId: me.id, amount, method } });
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
  if (result.state === "PENDING") return;
  if (result.state === "PAID" && !result.amount.equals(recharge.amount)) {
    logger.error(`Recharge ${recharge.id} is for ${recharge.amount.toFixed(2)} but ${result.amount.toFixed(2)} was paid. Someone has to look at it.`);
    return;
  }
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.recharge.updateMany({
      // A payment can still arrive after we gave up on it, so "paid" also wins over failed and cancelled
      where: { id: recharge.id, status: result.state === "PAID" ? { not: "PAID" } : "PENDING" },
      data: { status: result.state, settledAt: new Date(), supplierRef: result.state === "PAID" ? result.supplierRef : undefined },
    });
    if (count === 0 || result.state !== "PAID") return;
    await moveMoney(tx, { businessId: recharge.businessId, kind: "RECHARGE", amount: recharge.amount, reference: `recharge:${recharge.id}` });
  });
}

/** Asks the payment company. When it does not answer, the recharge stays as it is and is asked about again later. */
async function refresh(recharge: Recharge) {
  try {
    await settle(recharge, await payment.check(recharge));
  } catch (error) {
    logger.error(`Could not check recharge ${recharge.id}`, error);
  }
}

const findMine = async (id: string, me: Customer) => {
  const recharge = await prisma.recharge.findUnique({ where: { id, businessId: me.business.id } });
  if (!recharge) throw new AppError("NOT_FOUND");
  return recharge;
};

/** One recharge. While it is unpaid, the payment company is asked first, so the page is right as soon as the customer comes back. */
async function get(id: string, me: Customer): Promise<RechargeDetail> {
  let recharge = await findMine(id, me);
  if (recharge.status === "PENDING" && recharge.method !== "BANK") {
    await countTry(WALLET_LIMITS.checkRecharge, me.business.id);
    await refresh(recharge);
    recharge = await findMine(id, me);
  }
  const waiting = recharge.status === "PENDING";
  return {
    ...viewOf(recharge),
    bankAccount: waiting && recharge.method === "BANK" ? (env.BANK_ACCOUNT ?? null) : null,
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

/** The buttons on the test page. Without the test supplier this does not exist. */
async function pressTestButton(id: string, state: "PAID" | "FAILED" | "CANCELLED", me: Customer) {
  const recharge = await findMine(id, me);
  if (!isTestPayment || recharge.method === "BANK") throw new AppError("NOT_FOUND");
  setTestResult(recharge, state);
  await settle(recharge, await payment.check(recharge));
}

/**
 * Asks about payments nobody came back from: people pay and then close the browser.
 * After a day without money we stop waiting. Bank transfers wait for a person instead.
 */
async function checkUnfinished(now = Date.now()) {
  const unfinished = await prisma.recharge.findMany({
    where: { status: "PENDING", method: { not: "BANK" }, createdAt: { lt: new Date(now - 5 * MINUTE) } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  for (const recharge of unfinished) {
    try {
      const result = await payment.check(recharge);
      const tooOld = recharge.createdAt.getTime() < now - 24 * 60 * MINUTE;
      await settle(recharge, result.state === "PENDING" && tooOld ? { state: "CANCELLED" } : result);
    } catch (error) {
      logger.error(`Could not check recharge ${recharge.id}`, error);
    }
  }
}

export const RechargeService = { start, settle, get, list, pressTestButton, checkUnfinished };
