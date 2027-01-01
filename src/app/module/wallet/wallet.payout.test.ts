import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { balance, giveMoney, paidIn } from "../../../test/wallet.js";
import { fillUp, lastSms, newAdmin, newCustomer, PASSWORD, type Browser } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import type { PayoutReviewView, PayoutView } from "./wallet.interface.js";
import { WALLET_LIMITS } from "./wallet.limits.js";

const WRONG = "not-the-password-9";
const ask = (browser: Browser, amount: string, password = PASSWORD) => browser.write("/wallet/payouts", { amount, password });
const mine = async (browser: Browser) => (await browser.read("/wallet/payouts")).body.data as PayoutView[];
const refundable = async (browser: Browser) => (await browser.read("/wallet")).body.data.refundable as string;
const waiting = async (admin: Browser, businessId: string) =>
  (await everyPage<PayoutReviewView>(admin, "/admin/payouts?tab=waiting")).find(({ business }) => business.id === businessId);
const send = (admin: Browser, id: string, form: object = {}) =>
  admin.write(`/admin/payouts/${id}/send`, { fee: "0", reference: "TX 9-AB", password: PASSWORD, ...form });

/** A customer who paid money in */
async function payer(taka = 1000) {
  const customer = await newCustomer();
  await paidIn(customer.businessId, taka);
  return customer;
}

describe("asking for money back", () => {
  it("takes it off the balance at once, tells the owner, and allows one at a time", async () => {
    const { browser, businessId, phone } = await payer();
    const answers = await Promise.all([ask(browser, "400"), ask(browser, "400"), ask(browser, "400")]);
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["PAYOUT_WAITING", "PAYOUT_WAITING", undefined]);
    expect(await balance(browser)).toBe("600.00");
    expect((await browser.read("/wallet")).body.data).toMatchObject({ refundable: "600.00", onTheWayBack: "400.00" });
    expect(await mine(browser)).toMatchObject([{ amount: "400.00", status: "WAITING", fee: null, reference: null }]);
    await backgroundDone();
    expect(lastSms(phone)).toContain("400.00");
    expect(await prisma.activityLog.count({ where: { businessId, action: "payout.asked" } })).toBe(1);
  });

  it("gives back only what was paid in and not spent, never a present", async () => {
    const { browser, businessId } = await payer();
    await giveMoney(businessId, "500");
    expect(await refundable(browser)).toBe("1000.00");
    expect((await ask(browser, "1000.01")).body.code).toBe("PAYOUT_TOO_HIGH");
    // 700 of the 1,500 are spent, the present first
    await prisma.business.update({ where: { id: businessId }, data: { balance: "800" } });
    expect(await refundable(browser)).toBe("800.00");
    const stranger = await newCustomer();
    await giveMoney(stranger.businessId, "500");
    expect((await ask(stranger.browser, "1")).body.code).toBe("PAYOUT_TOO_HIGH");
  });

  it("needs the password and a sensible amount, and has a limit", async () => {
    const { browser, businessId } = await payer();
    expect((await ask(browser, "100", WRONG)).body.code).toBe("WRONG_PASSWORD");
    for (const odd of ["0", "-5", "1.234", "all", ""]) expect((await ask(browser, odd)).body.code).toBe("VALIDATION_FAILED");
    await fillUp(WALLET_LIMITS.payout, businessId);
    expect((await ask(browser, "100")).body.code).toBe("TOO_MANY_TRIES");
    expect(await balance(browser)).toBe("1000.00");
  });
});

describe("sending money back", () => {
  it("shows which payments it came in with, and is written down once", async () => {
    const [{ browser: admin }, { browser, businessId, phone }] = [await newAdmin(), await payer(300)];
    await paidIn(businessId, 500, "NAGAD");
    await ask(browser, "600");
    const payout = await waiting(admin, businessId);
    expect(payout).toMatchObject({ amount: "600.00", phone, askedByUs: false });
    expect(payout?.cameIn.map(({ method, amount }) => [method, amount])).toEqual([
      ["NAGAD", "500.00"],
      ["BKASH", "300.00"],
    ]);
    expect((await admin.read("/admin/today")).body.data.waiting.payouts).toBeGreaterThan(0);

    const id = payout?.id ?? "";
    expect((await send(admin, id, { password: WRONG })).body.code).toBe("WRONG_PASSWORD");
    expect((await send(admin, id, { fee: "600.01" })).body.code).toBe("FEE_TOO_HIGH");
    expect((await send(admin, id, { reference: "" })).body.code).toBe("VALIDATION_FAILED");
    const answers = await Promise.all([1, 2].map(() => send(admin, id, { fee: "9.5" })));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["ALREADY_DONE", undefined]);
    await backgroundDone();
    expect(lastSms(phone)).toContain("590.50");
    expect(await mine(browser)).toMatchObject([{ status: "SENT", fee: "9.50", reference: "TX 9-AB" }]);
    expect(await balance(browser)).toBe("200.00");
    expect((await admin.write(`/admin/payouts/${id}/refuse`, { reason: "Too late" })).body.code).toBe("ALREADY_DONE");
  });

  it("puts the money on the balance again when it cannot be sent, and the customer reads why", async () => {
    const [{ browser: admin }, { browser, businessId, phone }] = [await newAdmin(), await payer()];
    await ask(browser, "1000");
    const id = (await waiting(admin, businessId))?.id ?? "";
    const reason = "This bKash account is closed";
    const answers = await Promise.all([1, 2].map(() => admin.write(`/admin/payouts/${id}/refuse`, { reason })));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["ALREADY_DONE", undefined]);
    expect([await balance(browser), await refundable(browser)]).toEqual(["1000.00", "1000.00"]);
    await backgroundDone();
    expect(lastSms(phone)).toContain(reason);
    expect(await mine(browser)).toMatchObject([{ status: "REFUSED", reason }]);
    expect((await ask(browser, "1000")).status).toBe(201);
  });

  it("works for someone who is suspended, also for what waits in a paused campaign", async () => {
    const [{ browser: admin }, { businessId, phone }] = [await newAdmin(), await payer()];
    const campaign = await prisma.campaign.create({ data: { businessId, name: "Eid", text: "Hi", status: "ACTIVE", held: "300", startAt: new Date() } });
    await prisma.$transaction([
      prisma.business.update({ where: { id: businessId }, data: { balance: "700" } }),
      prisma.walletEntry.create({ data: { businessId, kind: "SMS", amount: "-300", balanceAfter: "700", reference: `campaign:${campaign.id}` } }),
      prisma.sms.create({ data: { businessId, campaignId: campaign.id, phone: "+8801712345678", text: "Hi", parts: 1, price: "300" } }),
    ]);
    const customer = `/admin/customers/${businessId}`;
    await admin.write(`${customer}/suspend`, { reason: "Scam texts" });
    expect((await admin.read(customer)).body.data).toMatchObject({ refundable: "700.00", openCampaigns: 1, payout: null });
    expect((await admin.write(`${customer}/campaigns/cancel`)).status).toBe(200);
    expect((await admin.write(`${customer}/campaigns/cancel`)).body.code).toBe("ALREADY_DONE");
    expect((await admin.write(`${customer}/payout`, { amount: "1000", password: WRONG })).body.code).toBe("WRONG_PASSWORD");
    expect((await admin.write(`${customer}/payout`, { amount: "1000", password: PASSWORD })).status).toBe(200);
    expect((await admin.read(customer)).body.data).toMatchObject({ balance: "0.00", openCampaigns: 0, payout: { amount: "1000.00" } });
    const payout = await waiting(admin, businessId);
    expect(payout).toMatchObject({ phone, askedByUs: true });
    expect((await send(admin, payout?.id ?? "")).status).toBe(200);
  });

  it("says when there is no such payout or customer", async () => {
    const { browser: admin } = await newAdmin();
    expect((await send(admin, randomUUID())).body.code).toBe("NOT_FOUND");
    expect((await admin.write(`/admin/customers/${randomUUID()}/payout`, { amount: "1", password: PASSWORD })).body.code).toBe("NOT_FOUND");
  });
});
