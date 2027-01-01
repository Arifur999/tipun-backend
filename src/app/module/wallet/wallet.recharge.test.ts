import { afterEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "../../../generated/prisma/client.js";
import { fillUp, lastSms, newCustomer, type Browser } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { balance, press, start, startOne } from "../../../test/wallet.js";
import { payment, type PaymentResult } from "../../lib/payment.js";
import { prisma } from "../../lib/prisma.js";
import { WALLET_LIMITS } from "./wallet.limits.js";
import { RechargeService } from "./wallet.recharge.js";

const findRecharge = (id: string) => prisma.recharge.findUniqueOrThrow({ where: { id } });
const paid = (supplierRef: string, amount = 500): PaymentResult => ({ state: "PAID", amount: new Prisma.Decimal(amount), supplierRef });

const makeOlder = (id: string, hours: number) => prisma.recharge.update({ where: { id }, data: { createdAt: new Date(Date.now() - hours * 3_600_000) } });

const askCompany = vi.spyOn(payment, "check");

afterEach(() => askCompany.mockReset());

describe("recharge", () => {
  it("adds the money only after it was paid", async () => {
    const { browser, id } = await startOne();
    expect(await balance(browser)).toBe("0.00");
    expect((await browser.read(`/wallet/recharges/${id}`)).body.data).toMatchObject({ status: "PENDING", testPayment: true, amount: "500.00" });
    expect((await press(browser, id)).status).toBe(200);
    expect(await balance(browser)).toBe("500.00");
    expect((await browser.read(`/wallet/recharges/${id}`)).body.data).toMatchObject({ status: "PAID", testPayment: false });
    const { data, meta } = (await browser.read("/wallet/entries")).body;
    expect(data).toMatchObject([{ kind: "RECHARGE", amount: "500.00", balanceAfter: "500.00" }]);
    expect(meta).toMatchObject({ page: 1, total: 1, totalPage: 1 });
  });

  it("sends the customer back to the page in their language", async () => {
    const { browser } = await newCustomer();
    expect((await start(browser)).body.data.payUrl).toMatch(/^http:\/\/localhost:3000\/en\/dashboard\/recharge\/[\w-]+$/);
    expect((await start(browser, { language: "bn" })).body.data.payUrl).toMatch(/^http:\/\/localhost:3000\/dashboard\/recharge\/[\w-]+$/);
  });

  it("adds nothing for a failed or cancelled payment", async () => {
    for (const state of ["FAILED", "CANCELLED"]) {
      const { browser, id } = await startOne();
      await press(browser, id, state);
      expect((await findRecharge(id)).status).toBe(state);
      expect(await balance(browser)).toBe("0.00");
    }
  });

  it("adds the money once when the news arrives many times at once", async () => {
    const { browser, id } = await startOne();
    const recharge = await findRecharge(id);
    await Promise.all(Array.from({ length: 12 }, () => RechargeService.settle(recharge, paid(`trx-${id}`))));
    expect(await balance(browser)).toBe("500.00");
  });

  it("does not count one payment for two recharges", async () => {
    const { browser, id } = await startOne();
    const { id: second } = (await start(browser)).body.data as { id: string };
    await RechargeService.settle(await findRecharge(id), paid(`trx-${id}`));
    await RechargeService.settle(await findRecharge(second), paid(`trx-${id}`));
    expect(await balance(browser)).toBe("500.00");
    // Without an amount, so nobody can add it by hand either
    expect(await findRecharge(second)).toMatchObject({ status: "FAILED", paidAmount: null });
    await RechargeService.settle(await findRecharge(second), paid(`trx-${id}`, 400));
    expect(await findRecharge(second)).toMatchObject({ status: "FAILED", paidAmount: null });
  });

  it("adds nothing when another amount was paid", async () => {
    const { browser, id } = await startOne();
    askCompany.mockResolvedValue(paid(`trx-${id}`, 10));
    const shown = (await browser.read(`/wallet/recharges/${id}`)).body.data;
    expect(shown).toMatchObject({ status: "PENDING", amount: "500.00", paidAmount: "10.00" });
    expect(await balance(browser)).toBe("0.00");
  });

  it("cannot be failed again after it was paid", async () => {
    const { browser, id } = await startOne();
    await press(browser, id);
    await press(browser, id, "FAILED");
    expect((await findRecharge(id)).status).toBe("PAID");
    expect(await balance(browser)).toBe("500.00");
  });

  it("shows the last state when the payment company does not answer", async () => {
    const { browser, id } = await startOne();
    askCompany.mockRejectedValue(new Error("no answer"));
    const response = await browser.read(`/wallet/recharges/${id}`);
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe("PENDING");
  });
});

describe("bank transfer", () => {
  it("shows where to send the money and waits for a person", async () => {
    const { browser, id } = await startOne({ method: "BANK" });
    expect((await browser.read(`/wallet/recharges/${id}`)).body.data).toMatchObject({ bankAccount: "Test Bank, account 123", testPayment: false });
    expect((await press(browser, id)).status).toBe(404);
    await makeOlder(id, 48);
    await RechargeService.checkUnfinished();
    expect((await findRecharge(id)).status).toBe("PENDING");
  });

  it("is cancelled by itself when nothing came for two weeks", async () => {
    const { browser, id } = await startOne({ method: "BANK" });
    const { createdAt } = await makeOlder(id, 13 * 24);
    await RechargeService.checkUnfinished();
    const shown = (await browser.read(`/wallet/recharges/${id}`)).body.data;
    expect(shown).toMatchObject({ status: "PENDING", waitsUntil: new Date(createdAt.getTime() + 14 * 86_400_000).toISOString() });
    await makeOlder(id, 15 * 24);
    await RechargeService.checkUnfinished();
    expect((await browser.read(`/wallet/recharges/${id}`)).body.data).toMatchObject({ status: "CANCELLED", bankAccount: null, waitsUntil: null });
  });
});

describe("cancelling a recharge", () => {
  it("is done by its owner, once, and never after it was paid", async () => {
    const { browser, id } = await startOne({ method: "BANK" });
    const { browser: stranger } = await newCustomer();
    const cancel = async (who: Browser, which: string) => (await who.write(`/wallet/recharges/${which}/cancel`)).body.code;
    expect(await cancel(stranger, id)).toBe("NOT_FOUND");
    expect(await cancel(browser, id)).toBeUndefined();
    expect(await cancel(browser, id)).toBe("ALREADY_DONE");
    expect((await findRecharge(id)).status).toBe("CANCELLED");
    const { browser: payer, id: paidOne } = await startOne();
    await press(payer, paidOne);
    expect(await cancel(payer, paidOne)).toBe("ALREADY_DONE");
  });
});

describe("someone who pays in one window and cancels in another", () => {
  it("cannot cancel what is paid already", async () => {
    const { browser, id } = await startOne();
    askCompany.mockResolvedValue(paid(`trx-${id}`));
    expect((await browser.write(`/wallet/recharges/${id}/cancel`)).body.code).toBe("ALREADY_DONE");
    expect([(await findRecharge(id)).status, await balance(browser)]).toEqual(["PAID", "500.00"]);
  });

  it("gets the money as soon as they look again, and an SMS about it", async () => {
    const { browser, id } = await startOne();
    const { user } = await prisma.recharge.findUniqueOrThrow({ where: { id }, include: { user: true } });
    const look = async () => (await browser.read(`/wallet/recharges/${id}`)).body.data.status as string;
    askCompany.mockResolvedValue({ state: "PENDING" });
    expect((await browser.write(`/wallet/recharges/${id}/cancel`)).status).toBe(200);
    expect(await look()).toBe("CANCELLED");
    askCompany.mockResolvedValue(paid(`trx-${id}`));
    expect([await look(), await balance(browser)]).toEqual(["PAID", "500.00"]);
    await backgroundDone();
    expect(lastSms(user?.phone ?? "")).toBe(smsText.recharged("bn", "500.00"));
  });

  it("hears about it also when they cancelled while we were asking", async () => {
    const { browser, id } = await startOne();
    const asBefore = await prisma.recharge.findUniqueOrThrow({ where: { id }, include: { user: true } });
    askCompany.mockResolvedValue({ state: "PENDING" });
    await browser.write(`/wallet/recharges/${id}/cancel`);
    await RechargeService.settle(asBefore, paid(`trx-${id}`));
    await backgroundDone();
    expect([await balance(browser), lastSms(asBefore.user?.phone ?? "")]).toEqual(["500.00", smsText.recharged("bn", "500.00")]);
  });

  it("is not asked about for ever", async () => {
    const { browser, id } = await startOne();
    await RechargeService.settle(await findRecharge(id), { state: "CANCELLED" });
    await makeOlder(id, 73);
    askCompany.mockClear();
    await browser.read(`/wallet/recharges/${id}`);
    expect(askCompany).not.toHaveBeenCalled();
  });
});

describe("payments nobody came back from", () => {
  it("still shows the page to someone who looked too often", async () => {
    const { browser, businessId } = await newCustomer();
    const { id } = (await start(browser)).body.data as { id: string };
    await fillUp(WALLET_LIMITS.checkRecharge, businessId);
    expect((await browser.read(`/wallet/recharges/${id}`)).body.data.status).toBe("PENDING");
    expect(askCompany).not.toHaveBeenCalled();
  });

  it("gets to a new one even when 250 older ones stay open", async () => {
    const { browser, businessId } = await newCustomer();
    const { id } = (await start(browser)).body.data as { id: string };
    await makeOlder(id, 1);
    await prisma.recharge.createMany({
      data: Array.from({ length: 250 }, (_, n) => ({
        code: `${businessId.slice(-12)}-${n}`,
        businessId,
        amount: 500,
        method: "CARD" as const,
        createdAt: new Date(Date.now() - 2 * 3_600_000),
      })),
    });
    askCompany.mockImplementation(async (recharge) => (recharge.id === id ? paid(`trx-${id}`) : { state: "PENDING" }));
    // Other tests leave unpaid recharges behind as well, so give the line a few rounds
    for (let round = 0; round < 5 && (await findRecharge(id)).status === "PENDING"; round++) await RechargeService.checkUnfinished();
    expect(await balance(browser)).toBe("500.00");
    await prisma.recharge.deleteMany({ where: { businessId, method: "CARD" } });
  });

  it("finds money that arrived after the payment was cancelled", async () => {
    const { browser, id } = await startOne();
    await RechargeService.settle(await findRecharge(id), { state: "CANCELLED" });
    await makeOlder(id, 30);
    askCompany.mockImplementation(async (recharge) => (recharge.id === id ? paid(`trx-${id}`) : { state: "PENDING" }));
    await RechargeService.checkUnfinished();
    expect(await balance(browser)).toBe("500.00");
  });

  it("adds the money when it was paid after all, even after we gave up", async () => {
    const { browser, id } = await startOne();
    await makeOlder(id, 25);
    await RechargeService.checkUnfinished();
    expect((await findRecharge(id)).status).toBe("CANCELLED");
    await RechargeService.settle(await findRecharge(id), paid(`trx-${id}`));
    expect(await balance(browser)).toBe("500.00");
  });

  it("asks the payment company about the ones still open", async () => {
    const { browser, id } = await startOne();
    await makeOlder(id, 1);
    askCompany.mockImplementation(async (recharge) => (recharge.id === id ? paid(`trx-${id}`) : { state: "PENDING" }));
    await RechargeService.checkUnfinished();
    expect(await balance(browser)).toBe("500.00");
  });
});
