import { randomUUID } from "node:crypto";
import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../app/lib/prisma.js";
import { moveMoney } from "../app/module/wallet/wallet.money.js";
import { newCustomer, type Browser } from "./website.js";

export const start = (browser: Browser, form: object = {}) => browser.write("/wallet/recharges", { amount: 500, method: "BKASH", language: "en", ...form });
export const balance = async (browser: Browser): Promise<string> => (await browser.read("/wallet")).body.data.balance;
export const press = (browser: Browser, id: string, state = "PAID") => browser.write(`/wallet/recharges/${id}/test`, { state });

/** A new customer with one unpaid recharge of 500 taka. */
export async function startOne(form: object = {}) {
  const { browser } = await newCustomer();
  const { id } = (await start(browser, form)).body.data as { id: string };
  return { browser, id };
}

/** Puts money on a balance without a recharge. */
export async function giveMoney(businessId: string, taka: string) {
  const amount = new Prisma.Decimal(taka);
  if (amount.gt(0)) await prisma.$transaction((tx) => moveMoney(tx, { businessId, kind: "ADJUSTMENT", amount, reference: `test:${businessId}` }));
}

/** Money the customer really paid in */
export async function paidIn(businessId: string, taka: number, method: "BKASH" | "NAGAD" = "BKASH") {
  const id = randomUUID();
  const amount = new Prisma.Decimal(taka);
  await prisma.recharge.create({ data: { id, code: id, businessId, amount, method, status: "PAID", supplierRef: `test:${id}`, settledAt: new Date() } });
  await prisma.$transaction((tx) => moveMoney(tx, { businessId, kind: "RECHARGE", amount, reference: `recharge:${id}` }));
}
