import { describe, expect, it } from "vitest";
import { newSoftware } from "../../../test/software.js";
import { newVoice } from "../../../test/voice.js";
import { newAdmin, PASSWORD, type Browser } from "../../../test/website.js";
import { dhakaDay } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { payForCalls } from "../call/call.send.js";
import type { PriceView } from "../campaign/campaign.interface.js";
import { takeFee } from "./wallet.fee.js";
import type { WalletView } from "./wallet.interface.js";

const parcel = { to: "01711000001", text: "Your parcel is on the way." };
const wallet = async (browser: Browser) => (await browser.read("/wallet")).body.data as WalletView;
const fees = (businessId: string) => prisma.walletEntry.findMany({ where: { businessId, kind: "FEE" } });
const agree = (businessId: string, monthFee: string | null = "1000") => prisma.business.update({ where: { id: businessId }, data: { monthFee } });
/** As if the last SMS went out long ago */
const nextMonth = (businessId: string) => prisma.business.update({ where: { id: businessId }, data: { feeMonth: "2026-01" } });

describe("the monthly fee", () => {
  it("is nothing until we agree on one", async () => {
    const { browser, businessId, software } = await newSoftware();
    await software.send("/sms", parcel);
    expect(await wallet(browser)).toMatchObject({ balance: "99.60", monthFee: null });
    expect(await fees(businessId)).toEqual([]);
  });

  it("comes with the first SMS of a month, once, also when many go out at the same moment", async () => {
    const { browser, businessId, software } = await newSoftware("LIVE", { money: "2500" });
    await agree(businessId);
    expect(await wallet(browser)).toMatchObject({ balance: "2500.00", monthFee: { amount: "1000.00", taken: false } });
    const sent = await Promise.all(Array.from({ length: 5 }, (_, index) => software.send("/sms", { ...parcel, to: `0171100001${index}` })));
    expect(sent.map(({ status }) => status)).toEqual(Array(5).fill(sent[0]?.status));
    expect(await wallet(browser)).toMatchObject({ balance: "1498.00", monthFee: { amount: "1000.00", taken: true } });
    expect((await fees(businessId)).map(({ amount, reference }) => [amount.toFixed(2), reference])).toEqual([
      ["-1000.00", `fee:${businessId}:${dhakaDay().slice(0, 7)}`],
    ]);
  });

  it("starts with the next month when it is agreed on after something went out", async () => {
    const { browser, businessId, software } = await newSoftware("LIVE", { money: "2500" });
    await software.send("/sms", parcel);
    await agree(businessId);
    await software.send("/sms", parcel);
    expect(await wallet(browser)).toMatchObject({ balance: "2499.20", monthFee: { taken: true } });
    await nextMonth(businessId);
    await software.send("/sms", parcel);
    expect((await wallet(browser)).balance).toBe("1498.80");
  });

  it("lets nothing out while the balance holds the SMS but not the fee, and takes nothing", async () => {
    const { browser, businessId, software } = await newSoftware("LIVE", { money: "1000" });
    await agree(businessId);
    expect((await software.send("/sms", parcel)).body.error).toBe("not_enough_balance");
    expect(await wallet(browser)).toMatchObject({ balance: "1000.00", monthFee: { taken: false } });
    expect(await prisma.sms.count({ where: { businessId } })).toBe(0);
  });

  it("comes with a call as well, and never with a test key", async () => {
    const { browser, businessId } = await newSoftware("LIVE", { money: "2000" });
    await agree(businessId);
    await newVoice(businessId);
    await prisma.$transaction(async (tx) =>
      payForCalls(tx, businessId, (await tx.business.findUniqueOrThrow({ where: { id: businessId } })).spentToday.plus(1), "test-call:1"),
    );
    expect((await wallet(browser)).balance).toBe("999.00");
    const tester = await newSoftware("TEST", { money: "2000" });
    await agree(tester.businessId);
    await tester.software.send("/sms", parcel);
    expect(await wallet(tester.browser)).toMatchObject({ balance: "2000.00", monthFee: { taken: false } });
  });

  it("is in the price of a campaign before it starts", async () => {
    const { browser, businessId } = await newSoftware("LIVE", { money: "3000" });
    const people = [{ name: "Rahima", phone: "01711000001" }];
    const { id: listId } = (await browser.write("/contacts/lists", { name: "Winter", people })).body.data as { id: string };
    const draft = async () => (await browser.write("/campaigns", { listId, text: "Your order is ready", startAt: null })).body.data as PriceView;
    const before = await draft();
    expect(before).toMatchObject({ total: "0.40", fee: "0.00" });
    await agree(businessId);
    const start = async ({ id, total, fee }: PriceView) => (await browser.write(`/campaigns/${id}/start`, { maxCost: total, fee })).body.code;
    // Agreed on since they saw the price
    expect(await start(before)).toBe("PRICE_CHANGED");
    expect((await wallet(browser)).balance).toBe("3000.00");
    const after = await draft();
    expect(after).toMatchObject({ total: "1000.40", fee: "1000.00" });
    expect(await start(after)).toBeUndefined();
    expect((await wallet(browser)).balance).toBe("1999.60");
    expect(await prisma.campaign.findUniqueOrThrow({ where: { id: after.id } }).then(({ held }) => held.toFixed(2))).toBe("0.40");
    expect(await draft()).toMatchObject({ total: "0.40", fee: "0.00" });
  });

  it("never makes room for a campaign that grew since the customer saw the price", async () => {
    const { browser, businessId, software } = await newSoftware("LIVE", { money: "3000" });
    await agree(businessId);
    const people = [{ name: "Rahima", phone: "01711000001" }];
    const { id: listId } = (await browser.write("/contacts/lists", { name: "Winter", people })).body.data as { id: string };
    const seen = (await browser.write("/campaigns", { listId, text: "Your order is ready", startAt: null })).body.data as PriceView;
    // The fee went with another SMS, and someone in the team made the list longer
    await software.send("/sms", parcel);
    await browser.write(`/contacts/lists/${listId}/people`, { name: "Karim", phone: "01711000002" });
    const start = (more: object) => browser.write(`/campaigns/${seen.id}/start`, { maxCost: seen.total, ...more });
    expect((await start({ fee: seen.fee })).body.code).toBe("PRICE_CHANGED");
  });

  it("does not go back to a month that is over", async () => {
    const { browser, businessId, software } = await newSoftware("LIVE", { money: "3000" });
    await agree(businessId);
    // Another server, whose clock is a moment ahead, has taken the fee of the next month
    await prisma.business.update({ where: { id: businessId }, data: { feeMonth: "2999-01" } });
    await software.send("/sms", parcel);
    expect(await wallet(browser)).toMatchObject({ balance: "2999.60", monthFee: { taken: true } });
    expect((await prisma.business.findUniqueOrThrow({ where: { id: businessId } })).feeMonth).toBe("2999-01");
  });

  it("is taken once when two things ask for it at the same moment", async () => {
    const { businessId } = await newSoftware("LIVE", { money: "3000" });
    await agree(businessId);
    const taken = await Promise.all(Array.from({ length: 4 }, () => prisma.$transaction((tx) => takeFee(tx, businessId))));
    expect(taken.map((fee) => fee.toFixed(2)).sort()).toEqual(["0.00", "0.00", "0.00", "1000.00"]);
  });

  it("is agreed on by a Super Admin, who sees it in what a customer spent", async () => {
    const [{ browser: admin }, { browser, businessId, software }] = [await newAdmin(), await newSoftware("LIVE", { money: "1500" })];
    const save = async (monthFee: string | null, password = PASSWORD) =>
      (await admin.change(`/admin/customers/${businessId}/prices`, { SMS: null, BRAND_SMS: null, CALL_MINUTE: null, monthFee, password })).body.code;
    expect(await save("1000", "not-the-password-9")).toBe("WRONG_PASSWORD");
    for (const odd of ["0", "-5", "ten"]) expect(await save(odd)).toBe("VALIDATION_FAILED");
    expect(await save("1000")).toBeUndefined();
    expect(await prisma.activityLog.findFirst({ where: { businessId, action: "price.agreed" } })).toMatchObject({ note: "MONTH_FEE - > 1000.00" });
    await software.send("/sms", parcel);
    const seen = async () => (await admin.read(`/admin/customers/${businessId}`)).body.data;
    await expect.poll(async () => (await seen()).spentThisMonth).toBe("1000.40");
    expect(await seen()).toMatchObject({ monthFee: "1000.00" });
    // A day of theirs is about what they sent
    const { days } = (await browser.read("/overview")).body.data as { days: { spent: string }[] };
    expect(days.at(-1)?.spent).toBe("0.40");
    expect(await save(null)).toBeUndefined();
    expect((await wallet(browser)).monthFee).toBeNull();
  });
});
