import { beforeEach, describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { newVoice } from "../../../test/voice.js";
import { balance, giveMoney } from "../../../test/wallet.js";
import { delivered, lastSms, newAdmin, newCustomer, PASSWORD, type Browser } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import type { AreaToDo, AreaView } from "./area.interface.js";

const SMS = {
  channel: "SMS",
  district: "NOAKHALI",
  places: "Sonaimuri",
  text: "New shop in Sonaimuri, 20% off",
  people: 5000,
  startAt: null,
  note: "Shop owners",
};
const OFFER = { people: 4000, total: "2400", cost: "1800", note: null, password: PASSWORD };

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

/** A customer with money who asked for a price */
async function order(form: object = {}, taka = "3000") {
  const customer = await newCustomer();
  await giveMoney(customer.businessId, taka);
  const { status, body } = await customer.browser.write("/areas", { ...SMS, ...form });
  expect(status).toBe(201);
  return { ...customer, id: (body.data as AreaView).id };
}

const mine = async (browser: Browser) => (await browser.read("/areas")).body.data as AreaView[];
const find = async (admin: Browser, id: string, tab = "asked") => (await everyPage<AreaToDo>(admin, `/admin/areas?tab=${tab}`)).find((one) => one.id === id);
const accept = (browser: Browser, id: string, form = { people: 4000, total: "2400.00" }) => browser.write(`/areas/${id}/accept`, form);

describe("SMS to people in one area", () => {
  it("costs nothing until the customer says yes to our price, and only for the people it reached", async () => {
    const [{ browser: admin }, { browser, businessId, phone, id }] = [await newAdmin(), await order()];
    expect(await find(admin, id)).toMatchObject({ ...SMS, status: "ASKED", offer: null, cost: null, business: { id: businessId, level: "FULL" } });
    expect((await accept(browser, id)).body.code).toBe("OFFER_CHANGED");

    expect((await admin.write(`/admin/areas/${id}/offer`, OFFER)).status).toBe(200);
    await backgroundDone();
    expect(lastSms(phone)).toContain("এলাকা ধরে পাঠানোর দাম");
    const [offered] = await mine(browser);
    expect(offered).toMatchObject({ status: "PRICED", offer: { people: 4000, total: "2400.00", note: null } });
    // What we pay is nobody's business
    expect(JSON.stringify(offered)).not.toContain("1800");
    expect(await balance(browser)).toBe("3000.00");

    const answers = await Promise.all([accept(browser, id), accept(browser, id)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await balance(browser)).toBe("600.00");
    expect((await browser.write(`/areas/${id}/cancel`)).body.code).toBe("ALREADY_DONE");

    expect((await admin.write(`/admin/areas/${id}/finish`, { reached: 4001, password: PASSWORD })).body.code).toBe("TOO_MANY_REACHED");
    const done = await Promise.all([3000, 3000].map((reached) => admin.write(`/admin/areas/${id}/finish`, { reached, password: PASSWORD })));
    expect(done.map(({ status }) => status).sort()).toEqual([200, 409]);
    await backgroundDone();
    expect(await balance(browser)).toBe("1200.00");
    expect(lastSms(phone)).toContain("3000");
    expect((await mine(browser))[0]).toMatchObject({ status: "DONE", result: { people: 3000, spent: "1800.00" } });
    expect(await find(admin, id, "done")).toMatchObject({ cost: "1350.00" });
    const { spentToday } = await prisma.business.findUniqueOrThrow({ where: { id: businessId } });
    expect(spentToday.toFixed(2)).toBe("1800.00");
    const { days } = (await browser.read("/overview")).body.data as { days: { sms: number; spent: string }[] };
    expect(days.at(-1)).toMatchObject({ sms: 3000, spent: "1800.00" });
  });

  it("gives all the money back when we cannot do it after all", async () => {
    const [{ browser: admin }, { browser, phone, id }] = [await newAdmin(), await order()];
    await admin.write(`/admin/areas/${id}/offer`, OFFER);
    await accept(browser, id);
    expect((await admin.write(`/admin/areas/${id}/refuse`, { reason: "The supplier is out" })).status).toBe(200);
    await backgroundDone();
    expect(await balance(browser)).toBe("3000.00");
    expect(lastSms(phone)).toContain("The supplier is out");
    expect((await mine(browser))[0]).toMatchObject({ status: "REFUSED", refusedFor: "The supplier is out" });
  });

  it("takes a yes only for the price on the screen, in time and with enough money", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await order({}, "100")];
    await admin.write(`/admin/areas/${id}/offer`, OFFER);
    await admin.write(`/admin/areas/${id}/offer`, { ...OFFER, total: "2500" });
    expect((await accept(browser, id)).body.code).toBe("OFFER_CHANGED");
    const now = { people: 4000, total: "2500.00" };
    expect((await accept(browser, id, now)).body.code).toBe("NOT_ENOUGH_BALANCE");
    expect((await mine(browser))[0]?.status).toBe("PRICED");
    await prisma.areaOrder.update({ where: { id }, data: { offerUntil: new Date(Date.now() - 1000) } });
    expect((await mine(browser))[0]?.status).toBe("OVER");
    expect((await accept(browser, id, now)).body.code).toBe("OFFER_CHANGED");
  });

  it("goes nowhere while sending is stopped", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await order()];
    await admin.write(`/admin/areas/${id}/offer`, OFFER);
    await browser.write("/safety/stop");
    expect((await accept(browser, id)).body.code).toBe("SENDING_STOPPED");
    expect((await find(admin, id, "priced"))?.business).toMatchObject({ stoppedAt: expect.any(String), heldAt: null });
    expect(await balance(browser)).toBe("3000.00");
  });

  it("can be cancelled before the yes", async () => {
    const { browser, id } = await order();
    expect((await browser.write(`/areas/${id}/cancel`)).status).toBe(200);
    expect((await mine(browser))[0]?.status).toBe("CANCELLED");
  });

  it("stays with its owner", async () => {
    const [{ browser: admin }, { id }, other] = [await newAdmin(), await order(), await newCustomer()];
    await admin.write(`/admin/areas/${id}/offer`, OFFER);
    expect((await accept(other.browser, id)).status).toBe(404);
    expect((await other.browser.write(`/areas/${id}/cancel`)).status).toBe(404);
    expect(await mine(other.browser)).toEqual([]);
    expect((await other.browser.read("/admin/areas")).status).toBe(403);
  });
});

it("warns the customer when we call an order harmful", async () => {
  const [{ browser: admin }, { browser, phone, id }] = [await newAdmin(), await order()];
  expect((await admin.write(`/admin/areas/${id}/refuse`, { reason: "It scares people", harmful: true })).status).toBe(200);
  await backgroundDone();
  expect(lastSms(phone)).toContain("It scares people");
  expect((await browser.read("/safety/warning")).body.data).toMatchObject({ warning: { kind: "AREA", text: SMS.text, reason: "It scares people" } });
});

describe("what someone asks for", () => {
  it("needs a checked NID", async () => {
    const { browser } = await newCustomer("OWN_BUSINESS", "STARTER");
    expect((await browser.write("/areas", SMS)).body.code).toBe("KYC_NEEDED");
  });

  it("is for no more than 1,000 people a day until the business papers are checked", async () => {
    const [{ browser: admin }, { browser, businessId }] = [await newAdmin(), await newCustomer("OWN_BUSINESS", "VERIFIED")];
    await giveMoney(businessId, "3000");
    expect((await browser.write("/areas", { ...SMS, people: 1001 })).body.code).toBe("SMS_LIMIT");
    const [small, large] = [
      { ...OFFER, people: 400, total: "200", cost: "100" },
      { ...OFFER, people: 1000, total: "500", cost: "100" },
    ];
    const ids: string[] = [];
    for (const offer of [small, small, large]) {
      const { id } = (await browser.write("/areas", { ...SMS, people: 900 })).body.data as AreaView;
      expect((await admin.write(`/admin/areas/${id}/offer`, { ...OFFER, people: 1001 })).body.code).toBe("SMS_LIMIT");
      expect((await admin.write(`/admin/areas/${id}/offer`, offer)).status).toBe(200);
      ids.push(id);
    }
    // The two small ones fit into one day, and the large one only without them
    const yes = (index: number, { people, total }: typeof OFFER) => accept(browser, ids[index] ?? "", { people, total: `${total}.00` });
    const answers = await Promise.all([yes(0, small), yes(2, large), yes(1, small)]);
    expect(answers.filter(({ body }) => body.code === "SMS_LIMIT").length).toBeGreaterThan(0);
    const { _sum } = await prisma.areaOrder.aggregate({ where: { businessId, status: "ACCEPTED" }, _sum: { offerPeople: true, offerTotal: true } });
    expect([800, 1000]).toContain(_sum.offerPeople);
    expect(await balance(browser)).toBe((3000 - Number(_sum.offerTotal)).toFixed(2));
    // Tomorrow there is room again
    await prisma.areaOrder.updateMany({ where: { businessId, status: "ACCEPTED" }, data: { acceptedAt: new Date(Date.now() - 86_400_000) } });
    const rest = answers[1]?.status === 200 ? yes(0, small) : yes(2, large);
    expect((await rest).status).toBe(200);
  });

  it("may not threaten anyone, also not in the note", async () => {
    const { browser } = await newCustomer();
    expect((await browser.write("/areas", { ...SMS, text: "I will kill you" })).body.code).toBe("TEXT_HARMFUL");
    expect((await browser.write("/areas", { ...SMS, note: "I will kill you" })).body.code).toBe("TEXT_HARMFUL");
    expect((await browser.read("/safety/warning")).body.data).toMatchObject({ warning: { kind: "AREA", text: "I will kill you" } });
  });

  it.each([
    { district: "ATLANTIS" },
    { people: 99 },
    { text: "Dear {name}, come and see" },
    { text: "Open {লিংক}" },
    { channel: "CALL" },
    { startAt: new Date(Date.now() + 70 * 86_400_000).toISOString() },
  ])("has to make sense: %o", async (form) => {
    const { browser } = await newCustomer();
    expect((await browser.write("/areas", { ...SMS, ...form })).status).toBe(400);
  });

  it("can be calls with a recording we approved, which then cannot be deleted", async () => {
    const [{ browser: admin }, customer, other] = [await newAdmin(), await newCustomer(), await newCustomer()];
    const [ready, waiting] = [await newVoice(customer.businessId), await newVoice(customer.businessId, { name: "New", status: "WAITING" })];
    const foreign = await newVoice(other.businessId);
    const ask = (voiceId: string) => customer.browser.write("/areas", { ...SMS, channel: "CALL", text: undefined, voiceId });
    for (const { id } of [waiting, foreign]) expect((await ask(id)).body.code).toBe("VOICE_NOT_READY");
    const { body } = await ask(ready.id);
    expect(body.data).toMatchObject({ channel: "CALL", text: null, voice: "Order confirm" });
    expect(await find(admin, body.data.id as string)).toMatchObject({ voiceId: ready.id });
    expect((await customer.browser.remove(`/voices/${ready.id}`)).body.code).toBe("VOICE_IN_USE");
  });
});

it("does not let us sell below cost", async () => {
  const [{ browser: admin }, { id }] = [await newAdmin(), await order()];
  expect((await admin.write(`/admin/areas/${id}/offer`, { ...OFFER, total: "1700" })).status).toBe(400);
  expect((await admin.write(`/admin/areas/${id}/offer`, { ...OFFER, password: "wrong-password-1" })).body.code).toBe("WRONG_PASSWORD");
  const { body } = await admin.read("/admin/today");
  expect(body.data.waiting.areas).toBeGreaterThan(0);
});
