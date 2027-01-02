import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "../../../generated/prisma/client.js";
import { newSoftware } from "../../../test/software.js";
import { balance, giveMoney } from "../../../test/wallet.js";
import { delivered, newAdmin, newCustomer, PASSWORD, type Browser } from "../../../test/website.js";
import { dhakaDay, startOfDhakaDay } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { sendDue } from "../campaign/campaign.sender.js";
import type { PriceView, TodayView } from "./admin.interface.js";

/** Everything here changes something for every customer at once, so no other test may run next to it. */
const DAY = 86_400_000;
const daytime = new Date(startOfDhakaDay(new Date(Date.now() + DAY)).getTime() + 11 * 3_600_000);
const WRONG = "not-the-password-9";
const parcel = { to: "01712345678", text: "Your order is on its way." };

const today = async (admin: Browser) => (await admin.read("/admin/today")).body.data as TodayView;

/** Starts a campaign to one person. */
async function campaign(text: string) {
  const { browser, businessId } = await newCustomer();
  await giveMoney(businessId, "10");
  const list = await browser.write("/contacts/lists", { name: "Winter offer", people: [{ phone: "01711000001" }] });
  const { id, total } = (await browser.write("/campaigns", { listId: list.body.data.id, text, startAt: null })).body.data as { id: string; total: string };
  const start = () => browser.write(`/campaigns/${id}/start`, { maxCost: total });
  return { browser, start, state: async () => (await browser.read(`/campaigns/${id}`)).body.data.state as string };
}

const clean = async () => {
  await prisma.platform.deleteMany();
  await prisma.price.deleteMany();
};
beforeEach(async () => {
  await clean();
  await prisma.campaign.updateMany({ where: { settledAt: null, status: { not: "DRAFT" } }, data: { status: "CANCELLED", settledAt: new Date() } });
  delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" });
});
afterEach(clean);

describe("stopping everything", () => {
  it("holds every customer's SMS at once and lets them go on with the password", async () => {
    const [{ browser: admin }, { software, browser }, running, late] = [
      await newAdmin(),
      await newSoftware(),
      await campaign("Your order is ready"),
      await campaign("Your order is ready"),
    ];
    await running.start();
    expect((await admin.write("/admin/stop")).status).toBe(200);
    expect((await admin.write("/admin/stop")).status).toBe(200);
    expect((await today(admin)).stoppedAt).not.toBeNull();
    expect((await late.start()).body.code).toBe("SENDING_PAUSED");
    expect((await software.send("/sms", parcel)).status).toBe(503);
    // Nothing goes out, but what went out before can still be looked up
    expect((await software.read("/balance")).status).toBe(200);
    await sendDue(daytime);
    expect(delivered).not.toHaveBeenCalled();
    expect(await balance(browser)).toBe("100.00");
    expect((await browser.read("/safety")).body.data).toMatchObject({ stoppedAt: null, stoppedByUs: true });

    expect((await admin.write("/admin/allow", { password: WRONG })).body.code).toBe("WRONG_PASSWORD");
    expect((await admin.write("/admin/allow", { password: PASSWORD })).status).toBe(200);
    expect((await admin.write("/admin/allow", { password: PASSWORD })).body.code).toBe("ALREADY_DONE");
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(1);
    expect((await software.send("/sms", parcel)).status).toBe(201);
    expect(await prisma.activityLog.count({ where: { action: "platform.stopped" } })).toBe(1);
  });
});

describe("prices", () => {
  const SMS = { sell: "0.45", buy: "0.2875" };
  const BRAND_SMS = { sell: "0.70", buy: "0.55" };
  const CALL_MINUTE = { sell: "0.65", buy: "0.5" };
  const save = async (admin: Browser, form: object = {}) =>
    (await admin.change("/admin/prices", { SMS, BRAND_SMS, CALL_MINUTE, password: PASSWORD, ...form })).body.code;
  const agree = async (admin: Browser, businessId: string, own: object) =>
    (await admin.change(`/admin/customers/${businessId}/prices`, { SMS: null, BRAND_SMS: null, CALL_MINUTE: null, monthFee: null, ...own, password: PASSWORD }))
      .body.code;
  const prices = async (admin: Browser) => (await admin.read("/admin/prices")).body.data as PriceView[];

  it("start at midnight, are shown to customers before, and can be changed until then", async () => {
    const [{ browser: admin }, { browser }] = [await newAdmin(), await newCustomer()];
    const midnight = startOfDhakaDay(new Date(Date.now() + DAY)).toISOString();
    expect(await save(admin)).toBeUndefined();
    expect(await save(admin, { SMS: { ...SMS, sell: "0.50" } })).toBeUndefined();
    expect(await prices(admin)).toEqual([
      { service: "SMS", now: { sell: "0.40", buy: "0.00" }, next: { sell: "0.50", buy: "0.2875", startsAt: midnight } },
      { service: "BRAND_SMS", now: { sell: "0.65", buy: "0.00" }, next: { sell: "0.70", buy: "0.55", startsAt: midnight } },
      { service: "CALL_MINUTE", now: { sell: "0.60", buy: "0.00" }, next: { sell: "0.65", buy: "0.50", startsAt: midnight } },
    ]);
    expect((await browser.read("/wallet")).body.data).toMatchObject({
      prices: { SMS: { now: "0.40", next: { price: "0.50", from: midnight } }, CALL_MINUTE: { now: "0.60", next: { price: "0.65" } } },
    });

    await prisma.price.updateMany({ data: { startsAt: new Date(Date.now() - 1000) } });
    expect((await browser.read("/wallet")).body.data).toMatchObject({ prices: { SMS: { now: "0.50", next: null } } });
  });

  it("are never lower than what we pay, neither the usual one nor one for a single customer", async () => {
    const [{ browser: admin }, { businessId }] = [await newAdmin(), await newCustomer()];
    expect(await save(admin, { SMS: { sell: "0.28", buy: "0.2875" } })).toBe("VALIDATION_FAILED");
    expect(await save(admin, { SMS: { sell: "0", buy: "0" } })).toBe("VALIDATION_FAILED");
    expect(await save(admin, { password: WRONG })).toBe("WRONG_PASSWORD");
    await save(admin);
    await prisma.price.updateMany({ data: { startsAt: new Date(Date.now() - 1000) } });
    expect(await agree(admin, businessId, { SMS: "0.28" })).toBe("PRICE_TOO_LOW");
    expect(await agree(admin, businessId, { SMS: "0.29", CALL_MINUTE: "0.49" })).toBe("PRICE_TOO_LOW");
    expect(await agree(admin, businessId, { SMS: "0.29", BRAND_SMS: "0.54" })).toBe("PRICE_TOO_LOW");
    expect(await agree(admin, businessId, { SMS: "0.29", BRAND_SMS: "0.55", CALL_MINUTE: "0.50" })).toBeUndefined();
  });

  it("cannot make us lose money on a customer with a price of their own", async () => {
    const [{ browser: admin }, { businessId }] = [await newAdmin(), await newCustomer()];
    for (const own of [{ SMS: "0.20" }, { CALL_MINUTE: "0.20" }]) {
      expect(await agree(admin, businessId, own)).toBeUndefined();
      expect(await save(admin)).toBe("OWN_PRICE_TOO_LOW");
    }
    await agree(admin, businessId, {});
    expect(await save(admin)).toBeUndefined();
    // The new buying price only starts at midnight, but it counts from now on
    expect(await agree(admin, businessId, { SMS: "0.20" })).toBe("PRICE_TOO_LOW");
    expect(await agree(admin, businessId, { SMS: "0.29" })).toBeUndefined();
    await agree(admin, businessId, {});
  });

  it("keep the old price for a draft the customer has seen, or ask again", async () => {
    const [{ browser: admin }, { start }] = [await newAdmin(), await campaign("Your order is ready")];
    await save(admin);
    await prisma.price.updateMany({ data: { startsAt: new Date(Date.now() - 1000) } });
    expect((await start()).body.code).toBe("PRICE_CHANGED");
  });
});

it("today counts what went out, what it cost us and what is left", async () => {
  const { browser: admin } = await newAdmin();
  await prisma.price.create({ data: { service: "SMS", sell: "0.40", buy: "0.25", startsAt: new Date(Date.now() - 1000) } });
  // Earlier tests sent SMS, made calls, finished orders by area and turned names on as well
  await prisma.business.updateMany({ data: { senderName: null } });
  const longAgo = new Date(Date.now() - 30 * DAY);
  await Promise.all([
    prisma.sms.updateMany({ data: { claimedAt: longAgo } }),
    prisma.call.updateMany({ data: { claimedAt: longAgo } }),
    prisma.areaOrder.updateMany({ where: { status: "DONE" }, data: { settledAt: longAgo } }),
  ]);
  // Monthly fees of earlier tests stay, because nobody can change what is in the wallet
  const before = (await today(admin)).days.at(-1);
  const plus = (money: string | undefined, more: string) => new Prisma.Decimal(money ?? 0).plus(more).toFixed(2);
  const [{ software, businessId, phone }, test] = [await newSoftware("LIVE", { money: "6000" }), await newSoftware("TEST")];
  await prisma.business.update({ where: { id: businessId }, data: { monthFee: "5000" } });
  await software.send("/sms", parcel);
  await software.send("/sms", { ...parcel, text: "ক".repeat(100) });
  await test.software.send("/sms", parcel);
  delivered.mockResolvedValue({ state: "REFUSED", problem: "Wrong number" });
  await software.send("/sms", parcel);
  const call = { businessId, phone: "+8801712345678", price: "0.60", cost: "0.46", claimedAt: new Date() };
  await prisma.call.createMany({
    data: [
      { ...call, status: "ANSWERED" },
      { ...call, status: "MISSED" },
      { ...call, status: "ANSWERED", isTest: true },
    ],
  });

  const { days, top, costUnknown } = await today(admin);
  expect(days).toHaveLength(7);
  const { sales, profit } = { sales: plus(before?.sales, "5001.80"), profit: plus(before?.profit, "5000.59") };
  expect(days.at(-1)).toEqual({ day: dhakaDay(), sms: 3, calls: 1, sales, cost: "1.21", profit });
  expect(days[0]).toMatchObject({ sms: 0, calls: 0, sales: "0.00" });
  expect(top[0]).toMatchObject({ id: businessId, spent: "5001.80" });
  // What we pay for calls is not filled in yet
  expect(costUnknown).toBe(true);
  await prisma.price.create({ data: { service: "CALL_MINUTE", sell: "0.60", buy: "0.46", startsAt: new Date(Date.now() - 1000) } });
  expect((await today(admin)).costUnknown).toBe(false);
  // SMS under a name cost us something else, and we do not know what yet
  await prisma.business.update({ where: { id: businessId }, data: { senderName: "NUSRAT" } });
  expect((await today(admin)).costUnknown).toBe(true);
  const [customer] = (await admin.read(`/admin/customers?find=${phone.slice(-8)}`)).body.data;
  expect(customer).toMatchObject({ id: businessId, spentThisMonth: "5001.80" });
});

it("a rule that is off holds nothing back", async () => {
  const { browser: admin } = await newAdmin();
  const setOff = async (off: string[], password = PASSWORD) => (await admin.change("/admin/rules", { off, password })).body.code;
  expect(await setOff(["LINK"], WRONG)).toBe("WRONG_PASSWORD");
  expect(await setOff(["SOMETHING"])).toBe("VALIDATION_FAILED");
  expect(await setOff(["LINK"])).toBeUndefined();
  expect((await admin.read("/admin/rules")).body.data).toContainEqual({ rule: "LINK", on: false });
  const [link, prize] = [await campaign("See nusrat-fashion.com"), await campaign("You won a prize")];
  await link.start();
  await prize.start();
  expect([await link.state(), await prize.state()]).toEqual(["LIVE", "REVIEW"]);
});
