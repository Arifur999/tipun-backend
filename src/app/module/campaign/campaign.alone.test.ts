import { beforeEach, describe, expect, it } from "vitest";
import { balance, giveMoney } from "../../../test/wallet.js";
import { delivered, fillUp, newCustomer, PASSWORD, type Browser } from "../../../test/website.js";
import { isDaytime, sendingDay, startOfDhakaDay } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import type { CampaignDetail, PriceView } from "./campaign.interface.js";
import { DAILY_SMS } from "../kyc/kyc.level.js";
import { REPLY_LIMITS } from "../reply/reply.service.js";
import { CAMPAIGN_LIMITS } from "./campaign.limits.js";
import { sendDue } from "./campaign.sender.js";

const DAY = 86_400_000;
/** 11 AM in Bangladesh tomorrow, so the tests also pass at night */
const daytime = new Date(Math.floor(Date.now() / DAY) * DAY + DAY + 5 * 3_600_000);
const night = new Date(daytime.getTime() + 11 * 3_600_000);

const three = [{ name: "রহিমা", phone: "01711000001" }, { name: "Karim", phone: "01711000002" }, { phone: "01711000003" }];
type People = { name?: string; phone: string }[];

async function customerWith(money: string, people: People = three) {
  const customer = await newCustomer();
  const { businessId, browser } = customer;
  await giveMoney(businessId, money);
  const list = await browser.write("/contacts/lists", { name: "Winter offer", people });
  return { ...customer, listId: list.body.data.id as string };
}

const draft = async (browser: Browser, form: object) =>
  (await browser.write("/campaigns", { text: "Your order is ready", startAt: null, ...form })).body.data as PriceView;
const start = (browser: Browser, { id, total }: PriceView) => browser.write(`/campaigns/${id}/start`, { maxCost: total });
const report = async (browser: Browser, id: string) => (await browser.read(`/campaigns/${id}`)).body.data as CampaignDetail;
const moves = async (businessId: string) =>
  (await prisma.walletEntry.findMany({ where: { businessId }, orderBy: { createdAt: "asc" } })).map(({ kind, amount }) => `${kind} ${amount.toFixed(2)}`);
const textsTo = (phone: string) => delivered.mock.calls.filter(([to]) => to === phone).map(([, text]) => text);

beforeEach(async () => {
  // A round sends every campaign that is due, also one an earlier test left behind
  await prisma.campaign.updateMany({ where: { settledAt: null, status: { not: "DRAFT" } }, data: { status: "CANCELLED", settledAt: new Date() } });
  delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" });
});

describe("the price of a draft", () => {
  it("counts every person's own text", async () => {
    // 65 Bangla letters and a name: short names fit into one SMS, a long one does not
    const people = [
      { name: "রহিমা", phone: "01711000001" },
      { name: "মোহাম্মদ আবদুল করিম", phone: "01711000002" },
    ];
    const { browser, listId } = await customerWith("10", people);
    expect(await draft(browser, { listId, text: `{name}${"ক".repeat(65)}` })).toMatchObject({
      people: 2,
      stopped: 0,
      minParts: 1,
      maxParts: 2,
      total: "1.20",
      balance: "10.00",
    });
  });

  it("leaves out the people who asked to stop, and costs nothing yet", async () => {
    const { browser, businessId, listId } = await customerWith("10");
    await browser.write("/contacts/stopped", { phone: "01711000001" });
    expect(await draft(browser, { listId })).toMatchObject({ people: 2, stopped: 1, total: "0.80" });
    expect(await moves(businessId)).toEqual(["ADJUSTMENT 10.00"]);
  });

  it("refuses empty and odd texts, far away dates and someone else's list", async () => {
    const { browser, listId } = await customerWith("0");
    const other = await customerWith("0");
    const save = async (form: object) => (await browser.write("/campaigns", { listId, text: "Hello", startAt: null, ...form })).body.code;
    expect(await save({ text: "  " })).toBe("VALIDATION_FAILED");
    expect(await save({ text: "a\u0000b" })).toBe("VALIDATION_FAILED");
    expect(await save({ text: "a".repeat(601) })).toBe("VALIDATION_FAILED");
    expect(await save({ startAt: new Date(Date.now() + 61 * DAY).toISOString() })).toBe("VALIDATION_FAILED");
    expect(await save({ listId: other.listId })).toBe("NOT_FOUND");
    expect(await save({ text: "Two\nlines" })).toBeUndefined();
  });
});

describe("starting", () => {
  it("takes the highest cost at once and sends each person their own text", async () => {
    const { browser, businessId, listId } = await customerWith("10");
    const price = await draft(browser, { listId, text: "Dear {name}, see {link}" });
    expect((await start(browser, price)).status).toBe(200);
    expect(await balance(browser)).toBe("8.80");
    expect(delivered).not.toHaveBeenCalled();

    await sendDue(daytime);
    expect(textsTo("+8801711000002")[0]).toMatch(/^Dear Karim, see http:\/\/localhost:3000\/r\/[A-Za-z0-9]{8}$/);
    expect(textsTo("+8801711000003")[0]).toMatch(/^Dear, see http/);
    expect(await report(browser, price.id)).toMatchObject({ state: "FINISHED", people: 3, held: "1.20", spent: "1.20", counts: { SENT: 3, QUEUED: 0 } });
    expect(await moves(businessId)).toEqual(["ADJUSTMENT 10.00", "SMS -1.20"]);

    const lists = (await browser.read("/contacts/lists")).body.data;
    expect(lists[0].usedAt).not.toBeNull();
  });

  it("goes out under the name of the business, for the price of such an SMS", async () => {
    const { browser, businessId, listId } = await customerWith("10");
    await prisma.business.update({ where: { id: businessId }, data: { senderName: "NUSRAT", brandPrice: "0.55" } });
    const price = await draft(browser, { listId, asBrand: true });
    expect(price.total).toBe("1.65");
    await start(browser, price);
    await sendDue(daytime);
    expect(delivered.mock.calls.map(([, , sender]) => sender)).toEqual(["NUSRAT", "NUSRAT", "NUSRAT"]);
    expect(await report(browser, price.id)).toMatchObject({ state: "FINISHED", sender: "NUSRAT", spent: "1.65" });
  });

  it("does not go out under a name that was taken away in the meantime, and costs nothing", async () => {
    const { browser, businessId, listId } = await customerWith("10");
    const named = (senderName: string | null) => prisma.business.update({ where: { id: businessId }, data: { senderName } });
    await named("NUSRAT");
    const price = await draft(browser, { listId, asBrand: true });
    await start(browser, price);
    await named(null);
    await sendDue(daytime);
    expect(delivered).not.toHaveBeenCalled();
    expect(await report(browser, price.id)).toMatchObject({ state: "FINISHED", counts: { REFUSED: 3 }, spent: "0.00" });
    expect(await balance(browser)).toBe("10.00");
  });

  it("starts once, however often the button is pressed", async () => {
    const { browser, businessId, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    const answers = await Promise.all(Array.from({ length: 5 }, () => start(browser, price)));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    await Promise.all([sendDue(daytime), sendDue(daytime), sendDue(daytime)]);
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(3);
    expect(await moves(businessId)).toEqual(["ADJUSTMENT 10.00", "SMS -1.20"]);
  });

  it("needs enough balance, also when two campaigns start at the same moment", async () => {
    const { browser, listId } = await customerWith("1.50");
    const [one, two] = [await draft(browser, { listId }), await draft(browser, { listId })];
    const codes = (await Promise.all([start(browser, one), start(browser, two)])).map(({ body }) => body.code);
    expect(codes.sort()).toEqual(["NOT_ENOUGH_BALANCE", undefined]);
    expect(await balance(browser)).toBe("0.30");
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(3);
    const states = [await report(browser, one.id), await report(browser, two.id)].map(({ state }) => state);
    expect(states.sort()).toEqual(["DRAFT", "FINISHED"]);
  });

  it("asks again when it became more expensive than the customer saw", async () => {
    const { browser, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    await browser.write(`/contacts/lists/${listId}/people`, { name: "Late", phone: "01711000009" });
    expect((await start(browser, price)).body.code).toBe("PRICE_CHANGED");
    expect(await balance(browser)).toBe("10.00");
  });

  it("does not start for nobody", async () => {
    const { browser, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    await browser.remove(`/contacts/lists/${listId}`);
    expect((await start(browser, price)).body.code).toBe("NOBODY_LEFT");
  });

  it("does not let one customer touch another's campaign", async () => {
    const { browser, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    const { browser: other, listId: otherList } = await customerWith("10");
    const answers = [
      await start(other, price),
      await other.read(`/campaigns/${price.id}`),
      await other.read(`/campaigns/${price.id}/people`),
      await other.read(`/campaigns/${price.id}/everyone`),
      await other.change(`/campaigns/${price.id}`, { listId: otherList, text: "Mine now", startAt: null }),
      await other.write(`/campaigns/${price.id}/move`, { to: "PAUSED" }),
      await other.write(`/campaigns/${price.id}/cancel`),
      await other.write(`/campaigns/${price.id}/test`),
      await other.remove(`/campaigns/${price.id}`),
    ];
    expect(answers.map(({ body }) => body.code)).toEqual(answers.map(() => "NOT_FOUND"));
    expect((await other.read("/campaigns")).body.data).toEqual([]);
  });

  it("stops someone who starts campaign after campaign", async () => {
    const { browser, businessId, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    await fillUp(CAMPAIGN_LIMITS.start, businessId);
    expect((await start(browser, price)).body.code).toBe("TOO_MANY_TRIES");
  });
});

describe("sending", () => {
  it("waits for the start time and for the morning", async () => {
    const { browser, listId } = await customerWith("10");
    const startAt = new Date(daytime.getTime() + DAY);
    const price = await draft(browser, { listId, startAt: startAt.toISOString() });
    await start(browser, price);
    await sendDue(daytime);
    await sendDue(new Date(night.getTime() + DAY));
    expect(delivered).not.toHaveBeenCalled();
    expect((await report(browser, price.id)).state).toBe("NEXT");
    await sendDue(startAt);
    expect(delivered).toHaveBeenCalledTimes(3);
  });

  it("does not start at once what was planned for a time that is gone", async () => {
    const { browser, listId } = await customerWith("10");
    const late = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const saved = await browser.write("/campaigns", { text: "Your order is ready", listId, startAt: late(6).toISOString() });
    expect(saved.body.code).toBe("START_PASSED");
    const price = await draft(browser, { listId, startAt: new Date(Date.now() + DAY).toISOString() });
    await prisma.campaign.update({ where: { id: price.id }, data: { startAt: late(6) } });
    expect((await start(browser, price)).body.code).toBe("START_PASSED");
    expect((await report(browser, price.id)).state).toBe("DRAFT");
    // A few minutes to look at the cost are fine
    const close = await draft(browser, { listId, startAt: late(3).toISOString() });
    expect(close.startAt).toBeTruthy();
    expect((await start(browser, close)).status).toBe(200);
  });

  it("does not reach someone who asked to stop after the start, and gives that money back", async () => {
    const { browser, businessId, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    await start(browser, price);
    await browser.write("/contacts/stopped", { phone: "01711000002" });
    await sendDue(daytime);
    expect(textsTo("+8801711000002")).toEqual([]);
    expect(await report(browser, price.id)).toMatchObject({ state: "FINISHED", spent: "0.80", counts: { SENT: 2, STOPPED: 1 } });
    expect(await moves(businessId)).toEqual(["ADJUSTMENT 10.00", "SMS -1.20", "REFUND 0.40"]);
  });

  it("does not charge for what the supplier refused or never answered, and never sends those again", async () => {
    const { browser, listId } = await customerWith("10");
    delivered
      .mockResolvedValueOnce({ state: "REFUSED", problem: "BAD_NUMBER" })
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ state: "SENT", supplierRef: "x" });
    const price = await draft(browser, { listId });
    await start(browser, price);
    await sendDue(daytime);
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(3);
    expect(await report(browser, price.id)).toMatchObject({ spent: "0.40", counts: { SENT: 1, REFUSED: 2 } });
    expect(await balance(browser)).toBe("9.60");
  });

  it("tries again when the supplier was only busy", async () => {
    const { browser, listId } = await customerWith("10");
    delivered.mockResolvedValueOnce({ state: "BUSY" });
    const price = await draft(browser, { listId });
    await start(browser, price);
    await sendDue(daytime);
    expect(await report(browser, price.id)).toMatchObject({ state: "LIVE", counts: { SENT: 2, QUEUED: 1 } });
    await sendDue(daytime);
    expect(await report(browser, price.id)).toMatchObject({ state: "FINISHED", counts: { SENT: 3 } });
  });

  it("gives up on an SMS our server stopped in the middle of, without charging", async () => {
    const { browser, listId } = await customerWith("10", three.slice(0, 1));
    const price = await draft(browser, { listId });
    await start(browser, price);
    const claimed = (minutesAgo: number) =>
      prisma.sms.updateMany({ where: { campaignId: price.id }, data: { status: "SENDING", claimedAt: new Date(Date.now() - minutesAgo * 60_000) } });
    await claimed(9);
    await sendDue(daytime);
    expect((await report(browser, price.id)).counts.SENDING).toBe(1);
    await claimed(11);
    await sendDue(daytime);
    expect(delivered).not.toHaveBeenCalled();
    expect(await report(browser, price.id)).toMatchObject({ state: "FINISHED", spent: "0.00", counts: { REFUSED: 1 } });
    expect(await balance(browser)).toBe("10.00");
  });

  it("gives every customer a turn, however much one of them sends", async () => {
    const people = Array.from({ length: 60 }, (_, n) => ({ phone: `018${String(n).padStart(8, "0")}` }));
    const big = await customerWith("2000", people);
    for (let n = 0; n < 12; n++) await start(big.browser, await draft(big.browser, { listId: big.listId }));
    const small = await customerWith("10", [{ phone: "01911000001" }]);
    const price = await draft(small.browser, { listId: small.listId });
    await start(small.browser, price);
    await sendDue(daytime);
    expect((await report(small.browser, price.id)).state).toBe("FINISHED");
    expect(delivered).toHaveBeenCalledTimes(51);
  });

  it("copes with hundreds of refusals at once", async () => {
    delivered.mockResolvedValue({ state: "REFUSED", problem: "OFF" });
    const people = Array.from({ length: 50 }, (_, n) => ({ phone: `018${String(n).padStart(8, "0")}` }));
    const customers = await Promise.all(Array.from({ length: 10 }, () => customerWith("20", people)));
    const prices = await Promise.all(customers.map(({ browser, listId }) => draft(browser, { listId })));
    await Promise.all(prices.map((price, n) => start(customers[n]!.browser, price)));
    await sendDue(daytime);
    for (const [n, { browser }] of customers.entries()) {
      expect(await report(browser, prices[n]!.id)).toMatchObject({ state: "FINISHED", counts: { REFUSED: 50 } });
      expect(await balance(browser)).toBe("20.00");
    }
  });

  it("pauses, goes on, and gives back the rest when it is cancelled", async () => {
    const people = Array.from({ length: 60 }, (_, n) => ({ phone: `018${String(n).padStart(8, "0")}` }));
    const { browser, businessId, listId } = await customerWith("100", people);
    const price = await draft(browser, { listId });
    await start(browser, price);
    await browser.write(`/campaigns/${price.id}/move`, { to: "PAUSED" });
    await sendDue(daytime);
    expect(delivered).not.toHaveBeenCalled();

    await browser.write(`/campaigns/${price.id}/move`, { to: "ACTIVE" });
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(50);

    await Promise.all([browser.write(`/campaigns/${price.id}/cancel`), browser.write(`/campaigns/${price.id}/cancel`)]);
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(50);
    expect(await report(browser, price.id)).toMatchObject({ state: "CANCELLED", held: "24.00", spent: "20.00", counts: { SENT: 50, CANCELLED: 10 } });
    expect(await moves(businessId)).toEqual(["ADJUSTMENT 100.00", "SMS -24.00", "REFUND 4.00"]);
    // Nothing brings a cancelled campaign back
    await browser.write(`/campaigns/${price.id}/move`, { to: "ACTIVE" });
    expect((await report(browser, price.id)).state).toBe("CANCELLED");
  });

  it.each(["stoppedAt", "heldAt", "suspendedAt"])("sends nothing any more when %s is set in the middle of a round", async (field) => {
    const { browser, businessId, listId } = await customerWith("10");
    await prisma.business.update({ where: { id: businessId }, data: { level: "VERIFIED" } });
    await start(browser, await draft(browser, { listId }));
    let round = Promise.resolve();
    await prisma.$transaction(async (tx) => {
      await tx.business.update({ where: { id: businessId }, data: { [field]: new Date() } });
      // It finds the campaign, because nobody else can see our change yet, and then waits for us
      round = sendDue(daytime);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await round;
    expect(delivered).not.toHaveBeenCalled();
  });

  it("also ends a cancelled campaign whose last SMS came back from a busy supplier", async () => {
    const { browser, listId } = await customerWith("10", three.slice(0, 1));
    const price = await draft(browser, { listId });
    await start(browser, price);
    delivered.mockImplementationOnce(async () => {
      await browser.write(`/campaigns/${price.id}/cancel`);
      return { state: "BUSY" };
    });
    await sendDue(daytime);
    expect(await report(browser, price.id)).toMatchObject({ state: "CANCELLED", spent: "0.00" });
    expect(await balance(browser)).toBe("10.00");
  });

  it("keeps the report after the list is gone", async () => {
    const { browser, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    await start(browser, price);
    await browser.remove(`/contacts/lists/${listId}`);
    await sendDue(daytime);
    expect(await report(browser, price.id)).toMatchObject({ name: "Winter offer", listId: null, state: "FINISHED", counts: { SENT: 3 } });
  });
});

describe("a draft", () => {
  it("can be changed and deleted, but not once it has started", async () => {
    const { browser, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    const changed = await browser.change(`/campaigns/${price.id}`, { listId, text: "ক".repeat(71), startAt: null });
    expect(changed.body.data).toMatchObject({ maxParts: 2, total: "2.40" });
    await start(browser, changed.body.data);
    expect((await browser.change(`/campaigns/${price.id}`, { listId, text: "Too late", startAt: null })).body.code).toBe("NOT_FOUND");
    expect((await browser.remove(`/campaigns/${price.id}`)).body.code).toBe("NOT_FOUND");

    const second = await draft(browser, { listId });
    expect((await browser.remove(`/campaigns/${second.id}`)).status).toBe(200);
  });

  it("goes to the customer's own phone first, for the price of an SMS", async () => {
    const { browser, businessId, listId, phone } = await customerWith("1");
    const { id } = await draft(browser, { listId, text: "Dear {name}, hello" });
    expect((await browser.write(`/campaigns/${id}/test`)).status).toBe(200);
    expect(textsTo(phone)).toEqual(["Dear রহিমা, hello"]);

    delivered.mockResolvedValueOnce({ state: "REFUSED", problem: "OFF" });
    expect((await browser.write(`/campaigns/${id}/test`)).body.code).toBe("SMS_NOT_SENT");
    expect(await moves(businessId)).toEqual(["ADJUSTMENT 1.00", "SMS -0.40", "SMS -0.40", "REFUND 0.40"]);

    await browser.write(`/campaigns/${id}/test`);
    expect((await browser.write(`/campaigns/${id}/test`)).body.code).toBe("NOT_ENOUGH_BALANCE");
    expect(textsTo(phone)).toHaveLength(3);
  });

  it("puts nobody else's name into it when its own list is gone", async () => {
    const { browser, listId, phone } = await customerWith("1");
    const { id } = await draft(browser, { listId, text: "Dear {name}, hello" });
    await browser.write("/contacts/lists", { name: "Other", people: [{ name: "Salma", phone: "01711000009" }] });
    await prisma.contactList.delete({ where: { id: listId } });
    await browser.write(`/campaigns/${id}/test`);
    expect(textsTo(phone)).toEqual(["Dear, hello"]);
  });
});

describe("the link in an SMS", () => {
  const codeIn = (text = "") => /\/r\/(\w{8})/.exec(text)?.[1] ?? "";

  it("takes an answer, a change of mind and a stop that only the person can undo", async () => {
    const { browser, listId } = await customerWith("10");
    const price = await draft(browser, { listId, text: "Confirm your order: {link}" });
    await start(browser, price);
    const visitor = (await newCustomer()).browser;
    const early = await prisma.sms.findFirstOrThrow({ where: { campaignId: price.id } });
    expect((await visitor.read(`/replies/${early.linkCode}`)).body.code).toBe("LINK_EXPIRED");
    await sendDue(daytime);

    const code = codeIn(textsTo("+8801711000001")[0]);
    const page = (await visitor.read(`/replies/${code}`)).body.data;
    expect(page).toEqual({ business: "Nusrat Fashion", text: "Confirm your order:", reply: null, stopped: false });
    await visitor.write(`/replies/${code}`, { answer: "CANCELLED" });
    await visitor.write(`/replies/${code}`, { answer: "CONFIRMED" });
    expect((await report(browser, price.id)).replies).toEqual({ CONFIRMED: 1, CANCELLED: 0, CALL_ME: 0 });

    const tab = async (name: string) => (await browser.read(`/campaigns/${price.id}/people?tab=${name}`)).body.meta.total;
    expect([await tab("all"), await tab("confirmed"), await tab("cancelled"), await tab("none")]).toEqual([3, 1, 0, 2]);

    await visitor.write(`/replies/${code}`, { answer: "STOP" });
    const [stopped] = (await browser.read("/contacts/stopped")).body.data;
    expect(stopped).toMatchObject({ phone: "+8801711000001", byThemself: true });
    expect((await browser.remove(`/contacts/stopped/${stopped.id}`)).body.code).toBe("NOT_ALLOWED");
    expect(await draft(browser, { listId })).toMatchObject({ people: 2, stopped: 1 });

    await visitor.write(`/replies/${code}`, { answer: "ALLOW" });
    expect(await draft(browser, { listId })).toMatchObject({ people: 3, stopped: 0 });
  });

  it("works for everyone behind one address, and slows down only who guesses", async () => {
    const { browser, listId } = await customerWith("10", three.slice(0, 1));
    const price = await draft(browser, { listId, text: "{link}" });
    await start(browser, price);
    await sendDue(daytime);
    const code = codeIn(textsTo("+8801711000001")[0]);
    await fillUp(REPLY_LIMITS.wrong, browser.ip);
    expect((await browser.read("/replies/aaaaaaaa")).status).toBe(429);
    expect((await browser.read(`/replies/${code}`)).status).toBe(200);
    expect((await browser.write(`/replies/${code}`, { answer: "CONFIRMED" })).status).toBe(200);
    await fillUp(REPLY_LIMITS.answer, code);
    expect((await browser.write(`/replies/${code}`, { answer: "CANCELLED" })).status).toBe(429);
    await fillUp(REPLY_LIMITS.guessing, browser.ip);
    expect((await browser.read(`/replies/${code}`)).status).toBe(429);
  });

  it("works when the supplier never said whether the SMS went out, and closes after 30 days", async () => {
    const { browser, listId } = await customerWith("10", three.slice(0, 1));
    delivered.mockRejectedValueOnce(new Error("timeout"));
    const price = await draft(browser, { listId, text: "{link}" });
    await start(browser, price);
    await sendDue(daytime);
    const code = codeIn(textsTo("+8801711000001")[0]);
    expect((await browser.write(`/replies/${code}`, { answer: "STOP" })).status).toBe(200);
    await prisma.sms.updateMany({ where: { linkCode: code }, data: { claimedAt: new Date(Date.now() - 31 * DAY) } });
    expect((await browser.read(`/replies/${code}`)).body.code).toBe("LINK_EXPIRED");
  });

  it("gives nothing away for a wrong code and does not undo what the customer stopped by hand", async () => {
    const { browser, listId } = await customerWith("10", three.slice(0, 1));
    const price = await draft(browser, { listId, text: "{link}" });
    await start(browser, price);
    await sendDue(daytime);
    const code = codeIn(textsTo("+8801711000001")[0]);
    for (const wrong of ["aaaaaaaa", "short", "%27%20or%201"]) expect((await browser.read(`/replies/${wrong}`)).body.code).toBe("NOT_FOUND");
    expect((await browser.write(`/replies/${code}`, { answer: "DELETE" })).body.code).toBe("VALIDATION_FAILED");

    await browser.write("/contacts/stopped", { phone: "01711000001" });
    await browser.write(`/replies/${code}`, { answer: "ALLOW" });
    expect(await draft(browser, { listId })).toMatchObject({ people: 0, stopped: 1 });
  });
});

describe("a customer who stopped all sending", () => {
  it("has campaigns that wait and go on later", async () => {
    const { browser, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    await start(browser, price);
    await browser.write("/safety/stop");
    await sendDue(daytime);
    expect(delivered).not.toHaveBeenCalled();
    await browser.write("/safety/allow", { password: PASSWORD });
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(3);
    expect((await report(browser, price.id)).state).toBe("FINISHED");
  });
});

describe("what a customer spends in a day", () => {
  it("cannot be more than their own limit, and a campaign over it takes nothing", async () => {
    const { browser, listId } = await customerWith("10");
    await browser.change("/safety/limit", { dailyLimit: 2, password: PASSWORD });
    const [first, second] = [await draft(browser, { listId }), await draft(browser, { listId })];
    expect((await start(browser, first)).status).toBe(200);
    expect((await start(browser, second)).body.code).toBe("SPEND_LIMIT");
    expect(await balance(browser)).toBe("8.80");
    expect((await report(browser, second.id)).state).toBe("DRAFT");
  });

  it("goes down again for the part of a campaign that never went out", async () => {
    const { browser, listId } = await customerWith("10");
    const price = await draft(browser, { listId });
    await start(browser, price);
    const spent = async () => (await browser.read("/safety")).body.data.spentToday;
    expect(await spent()).toBe("1.20");
    await browser.write(`/campaigns/${price.id}/cancel`);
    expect(await spent()).toBe("0.00");
  });
});

describe("before the business papers are checked", () => {
  /** Someone with 1,000 SMS a day who already sent this many today */
  async function sentToday(parts: number) {
    const customer = await customerWith("10");
    await prisma.business.update({ where: { id: customer.businessId }, data: { level: "VERIFIED" } });
    const row = { businessId: customer.businessId, phone: "+8801711000009", text: "Earlier", price: "0.40", status: "SENT" } as const;
    const { id } = await prisma.sms.create({ data: { ...row, parts, claimedAt: sendingDay(new Date()) } });
    /** As if the night has passed */
    const nextDay = () => prisma.sms.update({ where: { id }, data: { claimedAt: new Date(Date.now() - 2 * DAY) } });
    return { ...customer, nextDay };
  }

  it("a campaign counts for the day it is planned for", async () => {
    const { browser, listId, businessId } = await sentToday(DAILY_SMS);
    const on = (days: number) => new Date(Date.now() + days * DAY).toISOString();
    const plan = async (days: number) => (await start(browser, await draft(browser, { listId, startAt: on(days) }))).body.code;
    expect(await plan(0)).toBe("SMS_LIMIT");
    expect(await plan(2)).toBeUndefined();
    // That day is full now, however long ago the first one was planned
    await prisma.sms.updateMany({ where: { businessId, status: "QUEUED" }, data: { parts: 400, createdAt: new Date(Date.now() - 9 * DAY) } });
    expect(await plan(2)).toBe("SMS_LIMIT");
    expect(await plan(3)).toBeUndefined();
  });

  it("a campaign that starts late in the evening counts for the next day", async () => {
    const { browser, listId, businessId } = await sentToday(0);
    const at = (days: number, hour: number) => new Date(startOfDhakaDay(new Date(Date.now() + days * DAY)).getTime() + hour * 3_600_000).toISOString();
    const plan = async (startAt: string) => (await start(browser, await draft(browser, { listId, startAt }))).body.code;
    expect(await plan(at(2, 22))).toBeUndefined();
    await prisma.sms.updateMany({ where: { businessId, status: "QUEUED" }, data: { parts: 400 } });
    expect(await plan(at(3, 10))).toBe("SMS_LIMIT");
    expect(await plan(at(2, 20))).toBeUndefined();
  });

  it("a long SMS that does not fit into today waits, and the report says why", async () => {
    const { browser, listId } = await sentToday(DAILY_SMS - 3);
    const price = await draft(browser, { listId });
    await start(browser, price);
    await prisma.sms.updateMany({ where: { campaignId: price.id }, data: { parts: 2 } });
    await sendDue(daytime);
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(1);
    expect((await report(browser, price.id)).waitsFor).toBe(isDaytime(new Date()) ? "TOMORROW" : "MORNING");
  });

  it("a campaign that meets a full day sends what fits and the rest the next day", async () => {
    const { browser, listId, nextDay } = await sentToday(DAILY_SMS - 3);
    const price = await draft(browser, { listId });
    await start(browser, price);
    // It was paused while other SMS filled the day
    await prisma.sms.updateMany({ where: { business: { campaigns: { some: { id: price.id } } }, status: "SENT" }, data: { parts: DAILY_SMS - 2 } });
    await sendDue(daytime);
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(2);
    expect((await report(browser, price.id)).state).toBe("LIVE");
    await nextDay();
    await sendDue(daytime);
    expect(delivered).toHaveBeenCalledTimes(3);
    expect((await report(browser, price.id)).state).toBe("FINISHED");
  });
});
