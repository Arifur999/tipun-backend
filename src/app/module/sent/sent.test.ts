import { randomInt } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Prisma } from "../../../generated/prisma/client.js";
import { newVoice } from "../../../test/voice.js";
import { fillUp, newAdmin, newCustomer, type Browser } from "../../../test/website.js";
import { dhakaDay } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import type { FoundView, SentView } from "./sent.interface.js";
import { SENT_LIMITS } from "./sent.limits.js";

const DAY = 86_400_000;
const ago = (time: number) => new Date(Date.now() - time);
const newPhone = () => `017${randomInt(1e8).toString().padStart(8, "0")}`;

const newSms = (businessId: string, more: Partial<Prisma.SmsUncheckedCreateInput> = {}) =>
  prisma.sms.create({ data: { businessId, phone: "+8801711000001", text: "Hello", parts: 1, price: "0.40", status: "SENT", claimedAt: new Date(), ...more } });
const newCall = (businessId: string, more: Partial<Prisma.CallUncheckedCreateInput> = {}) =>
  prisma.call.create({ data: { businessId, phone: "+8801711000002", price: "0.60", status: "ANSWERED", pressed: "1", claimedAt: new Date(), ...more } });

const look = async (browser: Browser, query = "") => {
  const { data, meta } = (await browser.read(`/sent?${query}`)).body as { data: SentView[]; meta: { total: number } };
  return { sent: data, total: meta.total };
};

describe("what a customer sent", () => {
  it("lists SMS, codes and calls with what they cost, the newest first, and nothing that never left", async () => {
    const [{ browser, businessId }, other] = [await newCustomer(), await newCustomer()];
    const { id: voiceId } = await newVoice(businessId);
    await newSms(businessId, { name: "Rahima", text: "Your order is ready", claimedAt: ago(4000) });
    await newSms(businessId, { isCode: true, text: "Code ••••••", claimedAt: ago(3000) });
    await newSms(businessId, { status: "REFUSED", claimedAt: ago(2000) });
    await newCall(businessId, { voiceId, seconds: 21, claimedAt: ago(1000) });
    await newCall(businessId, { status: "MISSED", pressed: null });
    await newSms(businessId, { status: "QUEUED", claimedAt: null });
    await newSms(businessId, { isTest: true });
    await newSms(other.businessId);

    const { sent, total } = await look(browser);
    expect(total).toBe(5);
    expect(sent.map(({ kind, status, cost }) => [kind, status, cost])).toEqual([
      ["CALL", "MISSED", "0.00"],
      ["CALL", "ANSWERED", "0.60"],
      ["SMS", "REFUSED", "0.00"],
      ["CODE", "SENT", "0.40"],
      ["SMS", "SENT", "0.40"],
    ]);
    expect(sent[1]).toMatchObject({ seconds: 21, pressed: "1", what: "Order confirm" });
    expect(sent[4]).toMatchObject({ name: "Rahima", what: "Your order is ready", phone: "+8801711000001", from: null });
    expect(JSON.stringify(sent)).not.toContain("business");

    const inTab = async (tab: string) => (await look(browser, `tab=${tab}`)).sent.map(({ kind, status }) => `${kind} ${status}`);
    expect(await inTab("sms")).toEqual(["SMS REFUSED", "SMS SENT"]);
    expect(await inTab("codes")).toEqual(["CODE SENT"]);
    expect(await inTab("calls")).toEqual(["CALL MISSED", "CALL ANSWERED"]);
    expect(await inTab("unsent")).toEqual(["CALL MISSED", "SMS REFUSED"]);
  });

  it("finds one person by number, however it is written, and one day in Bangladesh", async () => {
    const { browser, businessId } = await newCustomer();
    await newSms(businessId, { phone: "+8801812345678", claimedAt: ago(3 * DAY) });
    await newCall(businessId, { phone: "+8801812345678" });
    await newSms(businessId);
    for (const find of ["01812345678", "+880 1812-345678", "০১৮১২৩৪৫৬৭৮"]) expect((await look(browser, `find=${encodeURIComponent(find)}`)).total).toBe(2);
    expect((await look(browser, "find=0181234")).total).toBe(0);
    const day = dhakaDay(ago(3 * DAY));
    expect((await look(browser, `day=${day}`)).sent).toMatchObject([{ kind: "SMS", phone: "+8801812345678" }]);
    expect((await look(browser, "day=2027-02-31")).total).toBe(3);
  });

  it("goes on with the next page", async () => {
    const { browser, businessId } = await newCustomer();
    for (let i = 0; i < 21; i++) await newSms(businessId, { text: `${i}`, claimedAt: ago(i * 1000) });
    const { sent, total } = await look(browser, "page=2");
    expect([sent.map(({ what }) => what), total]).toEqual([["20"], 21]);
  });

  it("is not for strangers", async () => {
    const { browser } = await newAdmin();
    expect((await browser.read("/sent")).status).toBe(403);
  });
});

describe("looking up a number for someone who complains", () => {
  it("shows a Super Admin who wrote to it and what, and writes the look down once", async () => {
    const [{ browser: admin, userId }, one, two] = [await newAdmin(), await newCustomer(), await newCustomer()];
    const phone = newPhone();
    await newSms(one.businessId, { phone: `+88${phone}`, text: "First", claimedAt: ago(1000) });
    await newCall(two.businessId, { phone: `+88${phone}` });
    const found = (await admin.read(`/admin/sent?find=${phone}`)).body.data as FoundView[];
    expect(found.map(({ business, kind }) => [business.id, kind])).toEqual([
      [two.businessId, "CALL"],
      [one.businessId, "SMS"],
    ]);
    await admin.read(`/admin/sent?find=${phone}&page=2`);
    expect(await prisma.activityLog.findMany({ where: { userId, action: "number.searched" }, select: { note: true, businessId: true } })).toEqual([
      { note: `+88${phone}`, businessId: null },
    ]);
  });

  it("needs a whole number, stops somebody who tries one after the other, and is not for customers", async () => {
    const [{ browser: admin, userId }, { browser }] = [await newAdmin(), await newCustomer()];
    expect((await admin.read("/admin/sent?find=0171")).body.data).toEqual([]);
    expect(await prisma.activityLog.count({ where: { userId, action: "number.searched" } })).toBe(0);
    await fillUp(SENT_LIMITS.lookUp, userId);
    expect((await admin.read(`/admin/sent?find=${newPhone()}`)).body.code).toBe("TOO_MANY_TRIES");
    expect((await browser.read(`/admin/sent?find=${newPhone()}`)).status).toBe(403);
  });
});
