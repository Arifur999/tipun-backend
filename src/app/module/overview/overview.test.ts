import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Prisma } from "../../../generated/prisma/client.js";
import { newCustomer, type Browser } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import type { OverviewView } from "./overview.interface.js";

const DAY = 86_400_000;
const ago = (time: number) => new Date(Date.now() - time);

const overview = async (browser: Browser) => (await browser.read("/overview")).body.data as OverviewView;

const newSms = (businessId: string, more: Partial<Prisma.SmsUncheckedCreateInput> = {}) =>
  prisma.sms.create({ data: { businessId, phone: "+8801711000001", text: "Hello", parts: 1, price: "0.40", status: "SENT", claimedAt: new Date(), ...more } });
const newCall = (businessId: string, more: Partial<Prisma.CallUncheckedCreateInput> = {}) =>
  prisma.call.create({ data: { businessId, phone: "+8801711000002", price: "0.60", status: "ANSWERED", pressed: "1", claimedAt: new Date(), ...more } });
const newCampaign = (businessId: string, name: string) =>
  prisma.campaign.create({ data: { businessId, name, text: "Hello", status: "FINISHED", startAt: new Date() } });

describe("the overview", () => {
  it("is empty for somebody new, with seven days all the same", async () => {
    const { browser } = await newCustomer();
    const { days, today, answers, latest } = await overview(browser);
    expect(days).toHaveLength(7);
    expect(new Set(days.map(({ spent }) => spent))).toEqual(new Set(["0.00"]));
    expect(today).toEqual({ unsent: 0, missed: 0, confirmed: 0, cancelled: 0, callMe: 0 });
    expect({ answers, latest }).toEqual({ answers: [], latest: [] });
  });

  it("counts what was paid for, and apart from that what did not work", async () => {
    const [{ browser, businessId }, other] = [await newCustomer(), await newCustomer()];
    await Promise.all([
      newSms(businessId, { parts: 2, price: "0.80" }),
      newSms(businessId, { status: "REFUSED", parts: 3 }),
      newSms(businessId, { claimedAt: ago(2 * DAY) }),
      newSms(businessId, { claimedAt: ago(8 * DAY) }),
      newSms(businessId, { isTest: true, price: "0" }),
      newSms(businessId, { status: "QUEUED", claimedAt: null }),
      newCall(businessId),
      newCall(businessId, { status: "MISSED", pressed: null }),
      newSms(other.businessId),
    ]);
    const { days, today } = await overview(browser);
    expect(days.at(-1)).toMatchObject({ sms: 2, calls: 1, spent: "1.40" });
    expect(days.at(-3)).toMatchObject({ sms: 1, calls: 0, spent: "0.40" });
    expect(days.reduce((sum, { sms }) => sum + sms, 0)).toBe(3);
    expect(today).toMatchObject({ unsent: 3, missed: 1 });
  });

  it("names the campaigns where people said no or want a call, since yesterday", async () => {
    const { browser, businessId } = await newCustomer();
    const [orders, old] = [await newCampaign(businessId, "Orders"), await newCampaign(businessId, "Old")];
    await Promise.all([
      newSms(businessId, { campaignId: orders.id, reply: "CANCELLED", repliedAt: new Date() }),
      newSms(businessId, { campaignId: orders.id, reply: "CALL_ME", repliedAt: ago(DAY) }),
      newSms(businessId, { campaignId: orders.id, reply: "CONFIRMED", repliedAt: new Date() }),
      newSms(businessId, { campaignId: old.id, reply: "CANCELLED", repliedAt: ago(3 * DAY) }),
    ]);
    const { today, answers } = await overview(browser);
    expect(today).toMatchObject({ confirmed: 1, cancelled: 1, callMe: 0 });
    expect(answers).toEqual([{ campaignId: orders.id, name: "Orders", cancelled: 1, callMe: 1 }]);
  });

  it("shows the five newest SMS and calls, mixed, and never what a code was", async () => {
    const { browser, businessId } = await newCustomer();
    const { id: campaignId } = await newCampaign(businessId, "Orders");
    for (const minutes of [6, 5, 4]) await newSms(businessId, { claimedAt: ago(minutes * 60_000) });
    await newSms(businessId, { claimedAt: ago(3 * 60_000), isCode: true, text: "Your code is 739104" });
    await newCall(businessId, { claimedAt: ago(2 * 60_000), campaignId });
    await newSms(businessId, { claimedAt: ago(60_000), campaignId, reply: "CONFIRMED", repliedAt: new Date() });
    const { latest } = await overview(browser);
    expect(latest.map(({ kind }) => kind)).toEqual(["SMS", "CALL", "CODE", "SMS", "SMS"]);
    expect(latest[0]).toMatchObject({ from: "Orders", status: "SENT", reply: "CONFIRMED" });
    expect(latest[1]).toMatchObject({ from: "Orders", status: "ANSWERED", pressed: "1" });
    expect(JSON.stringify(latest)).not.toContain("739104");
  });

  it("needs a login", async () => {
    const { browser } = await newCustomer();
    browser.cookies.clear();
    expect((await browser.read("/overview")).status).toBe(401);
  });
});

describe("the report of one key", () => {
  const report = async (browser: Browser, id: string) => (await browser.read(`/api-keys/${id}/report`)).body;

  it("counts months for that key alone, and shows its newest messages", async () => {
    const { browser, businessId } = await newCustomer("SOFTWARE_COMPANY");
    const keyOf = (kind: "LIVE" | "TEST", name: string) =>
      prisma.apiKey.create({ data: { businessId, name, kind, hash: randomUUID(), ending: "abcd", allowedIps: [] } });
    const [clinic, shop, trial] = [await keyOf("LIVE", "Clinic"), await keyOf("LIVE", "Shop"), await keyOf("TEST", "Trial")];
    await Promise.all([
      newSms(businessId, { apiKeyId: clinic.id, parts: 2, price: "0.80" }),
      newCall(businessId, { apiKeyId: clinic.id }),
      newSms(businessId, { apiKeyId: clinic.id, claimedAt: ago(250 * DAY) }),
      newSms(businessId, { apiKeyId: shop.id }),
      newSms(businessId, { apiKeyId: trial.id, isTest: true, price: "0" }),
    ]);
    const { months, latest } = (await report(browser, clinic.id)).data;
    expect(months).toHaveLength(6);
    expect(months.at(-1)).toMatchObject({ sms: 2, calls: 1, spent: "1.40" });
    expect(months.slice(0, -1).every(({ sms }: { sms: number }) => sms === 0)).toBe(true);
    expect(latest).toHaveLength(2);
    expect((await report(browser, trial.id)).data).toMatchObject({ latest: [{ kind: "SMS", from: "Trial" }] });
    const stranger = await newCustomer();
    expect((await report(stranger.browser, clinic.id)).code).toBe("NOT_FOUND");
  });
});
