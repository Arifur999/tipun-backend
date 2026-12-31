import { beforeEach, describe, expect, it, vi } from "vitest";
import { wav } from "../../../test/sound.js";
import { newVoice } from "../../../test/voice.js";
import { balance, giveMoney } from "../../../test/wallet.js";
import { called, delivered, newCustomer, type Browser } from "../../../test/website.js";
import type { CallResult } from "../../lib/call.js";
import { prisma } from "../../lib/prisma.js";
import { endCall } from "../call/call.send.js";
import { callDue } from "./campaign.caller.js";
import type { CampaignDetail, PriceView } from "./campaign.interface.js";
import { sendDue } from "./campaign.sender.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 11 AM in Bangladesh in two days, so every call that is planned today is due by then */
const later = new Date(Math.floor(Date.now() / DAY) * DAY + 2 * DAY + 5 * HOUR);
const night = new Date(later.getTime() + 11 * HOUR);

const [RAHIMA, KARIM, SALMA] = ["+8801711000001", "+8801711000002", "+8801711000003"] as const;
const people = [{ name: "Rahima", phone: RAHIMA }, { name: "Karim", phone: KARIM }, { phone: SALMA }];

const end = (pressed: string | null, answered = true): CallResult => ({
  state: "TAKEN",
  supplierRef: "test",
  end: { answered, seconds: answered ? 18 : 0, pressed },
});

async function shop(money = "10") {
  const customer = await newCustomer();
  await giveMoney(customer.businessId, money);
  const list = await customer.browser.write("/contacts/lists", { name: "Orders", people });
  const { id: voiceId } = await newVoice(customer.businessId);
  return { ...customer, listId: list.body.data.id as string, voiceId };
}
type Shop = Awaited<ReturnType<typeof shop>>;

const write = ({ browser, listId, voiceId }: Shop, form: object = {}) =>
  browser.write("/campaigns", { listId, text: "Confirm your order: {link}", startAt: null, call: { voiceId, after: 2 }, ...form });
const start = (browser: Browser, { id, total }: PriceView) => browser.write(`/campaigns/${id}/start`, { maxCost: total });
const report = async (browser: Browser, id: string) => (await browser.read(`/campaigns/${id}`)).body.data as CampaignDetail;
const phones = () => called.mock.calls.map(([{ to }]) => to).sort();
const moves = async (businessId: string) =>
  (await prisma.walletEntry.findMany({ where: { businessId }, orderBy: { createdAt: "asc" } })).map(({ kind, amount }) => `${kind} ${amount.toFixed(2)}`);

/** Starts a campaign and sends its SMS. */
async function sent(customer: Shop) {
  const price = (await write(customer)).body.data as PriceView;
  expect((await start(customer.browser, price)).status).toBe(200);
  await sendDue(later);
  return price.id;
}

/** Taps the link and answers. */
async function answer(browser: Browser, campaignId: string, phone: string, choice: string) {
  const { linkCode } = await prisma.sms.findFirstOrThrow({ where: { campaignId, phone } });
  expect((await browser.write(`/replies/${linkCode}`, { answer: choice })).status).toBe(200);
}

beforeEach(async () => {
  await prisma.campaign.updateMany({ where: { settledAt: null, status: { not: "DRAFT" } }, data: { status: "CANCELLED", settledAt: new Date() } });
  delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" });
  called.mockReset().mockResolvedValue(end(null, false));
});

describe("a campaign with calls", () => {
  it("shows what the calls can cost and takes all of it at the start", async () => {
    const customer = await shop();
    const price = (await write(customer)).body.data as PriceView;
    expect(price).toMatchObject({ people: 3, total: "3.00", callTotal: "1.80" });
    await start(customer.browser, price);
    expect(await moves(customer.businessId)).toEqual(["ADJUSTMENT 10.00", "SMS -1.20", "CALL -1.80"]);
    expect(await report(customer.browser, price.id)).toMatchObject({
      held: "3.00",
      call: { name: "Order confirm", after: 2 },
      calls: { QUEUED: 3 },
      nextCallAt: null,
    });
  });

  it("says when the next call really comes, also when that is only the next morning", async () => {
    const customer = await shop();
    const id = await sent(customer);
    await prisma.call.updateMany({ where: { campaignId: id }, data: { callAt: night } });
    const morning = new Date(night.getTime() + 11 * HOUR).toISOString();
    expect((await report(customer.browser, id)).nextCallAt).toBe(morning);
    await customer.browser.write("/safety/stop");
    expect((await report(customer.browser, id)).nextCallAt).toBeNull();
  });

  it("calls only who did not answer, waits as long as it should, and gives back the rest", async () => {
    const customer = await shop();
    const { browser, businessId } = customer;
    const id = await sent(customer);
    await answer(browser, id, RAHIMA, "CONFIRMED");
    const { nextCallAt } = await report(browser, id);
    expect(new Date(nextCallAt ?? 0).getTime()).toBeGreaterThan(Date.now() + 1.9 * HOUR);
    await prisma.call.updateMany({ where: { campaignId: id }, data: { callAt: later } });
    await callDue(new Date(later.getTime() - 60_000));
    await callDue(night);
    expect(called).not.toHaveBeenCalled();
    expect((await report(browser, id)).state).toBe("LIVE");

    called.mockImplementation(async ({ to }) => end(to === KARIM ? "1" : null, to === KARIM));
    await callDue(later);
    await callDue(later);
    expect(phones()).toEqual([KARIM, SALMA]);
    expect(called.mock.calls[0]?.[0]).toMatchObject({ sound: wav(), keys: ["1", "2", "3", "9"] });
    await sendDue(later);
    const calls = { NOT_NEEDED: 1, ANSWERED: 1, MISSED: 1, QUEUED: 0 };
    expect(await report(browser, id)).toMatchObject({
      state: "FINISHED",
      spent: "1.80",
      calls,
      replies: { CONFIRMED: 2 },
      noReply: 1,
      unsent: 0,
      nextCallAt: null,
    });
    expect(await moves(businessId)).toEqual(["ADJUSTMENT 10.00", "SMS -1.20", "CALL -1.80", "REFUND 1.20"]);
    const seen = (await browser.read(`/campaigns/${id}/people`)).body.data;
    expect(seen.map(({ call }: { call: unknown }) => call)).toEqual([
      { status: "NOT_NEEDED", pressed: null },
      { status: "ANSWERED", pressed: "1" },
      { status: "MISSED", pressed: null },
    ]);
  });

  it("is over at once when everyone answers the SMS", async () => {
    const customer = await shop();
    const id = await sent(customer);
    for (const phone of [RAHIMA, KARIM, SALMA]) await answer(customer.browser, id, phone, "CONFIRMED");
    await sendDue(later);
    expect(await report(customer.browser, id)).toMatchObject({ state: "FINISHED", spent: "1.20", calls: { NOT_NEEDED: 3 } });
    expect(await balance(customer.browser)).toBe("8.80");
  });

  it("understands every key, and ignores one that means nothing", async () => {
    const customer = await shop();
    const { browser, businessId } = customer;
    const id = await sent(customer);
    const keys: Record<string, string> = { [RAHIMA]: "3", [KARIM]: "9", [SALMA]: "7" };
    called.mockImplementation(async ({ to }) => end(keys[to] ?? null));
    await callDue(later);
    await sendDue(later);
    expect(await report(browser, id)).toMatchObject({ state: "FINISHED", spent: "3.00", replies: { CALL_ME: 1, CONFIRMED: 0, CANCELLED: 0 } });
    expect((await browser.read(`/campaigns/${id}/people?tab=callme`)).body.data).toMatchObject([{ phone: RAHIMA, call: { pressed: "3" } }]);
    expect(await prisma.stoppedNumber.findMany({ where: { businessId } })).toMatchObject([{ phone: KARIM, byThemself: true }]);
    expect(await prisma.call.findFirst({ where: { campaignId: id, phone: SALMA } })).toMatchObject({ status: "ANSWERED", pressed: null, seconds: 18 });
  });

  it("does not call someone who asked to stop, before or after the SMS", async () => {
    const customer = await shop();
    const { browser } = customer;
    const price = (await write(customer)).body.data as PriceView;
    await start(browser, price);
    await browser.write("/contacts/stopped", { phone: RAHIMA });
    await sendDue(later);
    expect((await report(browser, price.id)).calls).toMatchObject({ STOPPED: 1, QUEUED: 2 });
    await browser.write("/contacts/stopped", { phone: KARIM });
    await answer(browser, price.id, SALMA, "STOP");
    await callDue(later);
    await sendDue(later);
    expect(called).not.toHaveBeenCalled();
    expect(await report(browser, price.id)).toMatchObject({ state: "FINISHED", calls: { STOPPED: 3 }, spent: "0.80" });
  });

  it("calls someone the SMS did not reach", async () => {
    const customer = await shop();
    delivered.mockResolvedValue({ state: "REFUSED", problem: "OFF" });
    called.mockResolvedValue(end("1"));
    const id = await sent(customer);
    await callDue(later);
    await sendDue(later);
    expect(await report(customer.browser, id)).toMatchObject({ spent: "1.80", counts: { REFUSED: 3 }, replies: { CONFIRMED: 3 }, unsent: 0, noReply: 0 });
    expect((await customer.browser.read(`/campaigns/${id}/people?tab=unsent`)).body.meta.total).toBe(0);
  });

  it("does not call before the SMS is out, and counts the hours from then", async () => {
    const customer = await shop();
    delivered.mockResolvedValue({ state: "BUSY" });
    const id = await sent(customer);
    await prisma.call.updateMany({ where: { campaignId: id }, data: { callAt: new Date(Date.now() - HOUR) } });
    await callDue(later);
    expect(called).not.toHaveBeenCalled();
    delivered.mockResolvedValue({ state: "SENT", supplierRef: "test" });
    await sendDue(later);
    expect(new Date((await report(customer.browser, id)).nextCallAt ?? 0).getTime()).toBeGreaterThan(Date.now() + 1.9 * HOUR);
    await callDue(later);
    expect(called).toHaveBeenCalledTimes(3);
  });

  it("comes to an end when our server stopped while it was sending", async () => {
    const customer = await shop();
    const price = (await write(customer)).body.data as PriceView;
    await start(customer.browser, price);
    // The supplier gets the SMS and we never hear what became of it
    delivered.mockReturnValue(new Promise(() => {}));
    void sendDue(later);
    await vi.waitFor(() => expect(delivered).toHaveBeenCalledTimes(3));
    await prisma.sms.updateMany({ where: { campaignId: price.id }, data: { claimedAt: new Date(Date.now() - 11 * 60_000) } });
    await sendDue(later);
    await callDue(later);
    await sendDue(later);
    expect(await report(customer.browser, price.id)).toMatchObject({ state: "FINISHED", counts: { REFUSED: 3 }, calls: { MISSED: 3 }, spent: "0.00" });
  });

  it("calls nobody twice, whatever the supplier does", async () => {
    const customer = await shop();
    const id = await sent(customer);
    called
      .mockResolvedValueOnce({ state: "REFUSED", problem: "BAD_NUMBER" })
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ state: "TAKEN", supplierRef: "later" });
    await Promise.all([callDue(later), callDue(later), callDue(later)]);
    await sendDue(later);
    expect(called).toHaveBeenCalledTimes(3);
    expect(await report(customer.browser, id)).toMatchObject({ state: "LIVE", calls: { REFUSED: 2, CALLING: 1 } });
    const { id: callId } = await prisma.call.findFirstOrThrow({ where: { campaignId: id, status: "CALLING" } });
    await Promise.all([1, 2].map(() => endCall(callId, { answered: true, seconds: 31, pressed: "2" })));
    await sendDue(later);
    expect(await report(customer.browser, id)).toMatchObject({ state: "FINISHED", spent: "1.80", replies: { CANCELLED: 1 } });
  });

  it("tries again when all lines are busy, and gives up on a call nobody tells us about", async () => {
    const customer = await shop();
    const id = await sent(customer);
    called.mockResolvedValueOnce({ state: "BUSY" }).mockResolvedValue({ state: "TAKEN", supplierRef: "lost" });
    await callDue(later);
    expect((await report(customer.browser, id)).calls).toMatchObject({ QUEUED: 1, CALLING: 2 });
    await callDue(later);
    expect(called).toHaveBeenCalledTimes(4);
    await prisma.call.updateMany({ where: { campaignId: id }, data: { claimedAt: new Date(Date.now() - 11 * 60_000) } });
    await callDue(later);
    await sendDue(later);
    expect(await report(customer.browser, id)).toMatchObject({ state: "FINISHED", calls: { REFUSED: 3 }, spent: "1.20" });
  });

  it("listens to who asks to stop, also when we hear of it long after we gave up", async () => {
    const customer = await shop();
    const id = await sent(customer);
    called.mockResolvedValue({ state: "TAKEN", supplierRef: "slow" });
    await callDue(later);
    await prisma.call.updateMany({ where: { campaignId: id }, data: { claimedAt: new Date(Date.now() - 11 * 60_000) } });
    await callDue(later);
    const calls = await prisma.call.findMany({ where: { campaignId: id }, orderBy: { phone: "asc" } });
    for (const [n, pressed] of ["9", "1", "5"].entries()) await endCall(calls[n]?.id ?? "", { answered: true, seconds: 12, pressed });
    expect(await prisma.stoppedNumber.findMany({ where: { businessId: customer.businessId } })).toMatchObject([{ phone: RAHIMA, byThemself: true }]);
    expect((await prisma.sms.findMany({ where: { campaignId: id }, orderBy: { phone: "asc" } })).map(({ reply }) => reply)).toEqual([null, "CONFIRMED", null]);
    // The money was settled without these calls
    await sendDue(later);
    expect(await report(customer.browser, id)).toMatchObject({ state: "FINISHED", calls: { REFUSED: 3 }, spent: "1.20" });
  });

  it("can be paused and cancelled while people still wait for their call", async () => {
    const customer = await shop();
    const { browser, businessId } = customer;
    const id = await sent(customer);
    expect((await report(browser, id)).nextCallAt).not.toBeNull();
    await browser.write(`/campaigns/${id}/move`, { to: "PAUSED" });
    expect((await report(browser, id)).nextCallAt).toBeNull();
    await callDue(later);
    expect(called).not.toHaveBeenCalled();
    await browser.write(`/campaigns/${id}/cancel`);
    await callDue(later);
    expect(called).not.toHaveBeenCalled();
    expect(await report(browser, id)).toMatchObject({ state: "CANCELLED", spent: "1.20", calls: { CANCELLED: 3 } });
    expect(await moves(businessId)).toEqual(["ADJUSTMENT 10.00", "SMS -1.20", "CALL -1.80", "REFUND 1.80"]);
  });

  it("stands still while the customer has stopped all sending", async () => {
    const customer = await shop();
    await sent(customer);
    await customer.browser.write("/safety/stop");
    await callDue(later);
    expect(called).not.toHaveBeenCalled();
  });
});

describe("the recording of a campaign", () => {
  it("has to be the customer's own and approved before the start", async () => {
    const [customer, other] = [await shop(), await shop()];
    expect((await write(customer, { call: { voiceId: other.voiceId, after: 2 } })).body.code).toBe("NOT_FOUND");
    expect((await write(customer, { call: { voiceId: customer.voiceId, after: 3 } })).body.code).toBe("VALIDATION_FAILED");
    const waiting = await newVoice(customer.businessId, { name: "New one", status: "WAITING" });
    const price = (await write(customer, { call: { voiceId: waiting.id, after: 1 } })).body.data as PriceView;
    expect((await start(customer.browser, price)).body.code).toBe("VOICE_NOT_READY");
    expect(await balance(customer.browser)).toBe("10.00");
  });

  it("is not played any more once we take it back", async () => {
    const customer = await shop();
    const id = await sent(customer);
    await prisma.voice.update({ where: { id: customer.voiceId }, data: { status: "REFUSED" } });
    await callDue(later);
    await sendDue(later);
    expect(called).not.toHaveBeenCalled();
    expect(await report(customer.browser, id)).toMatchObject({ state: "FINISHED", calls: { REFUSED: 3 }, spent: "1.20" });
  });

  it("cannot be deleted before the campaign is over", async () => {
    const customer = await shop();
    const { browser, voiceId } = customer;
    const price = (await write(customer)).body.data as PriceView;
    expect((await browser.remove(`/voices/${voiceId}`)).body.code).toBe("VOICE_IN_USE");
    await start(browser, price);
    expect((await browser.remove(`/voices/${voiceId}`)).body.code).toBe("VOICE_IN_USE");
    await sendDue(later);
    await callDue(later);
    await sendDue(later);
    expect((await browser.remove(`/voices/${voiceId}`)).status).toBe(200);
    expect((await report(browser, price.id)).call).toEqual({ voiceId: null, name: null, after: 2 });
  });
});
