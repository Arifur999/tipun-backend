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
