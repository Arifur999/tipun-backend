import { beforeEach, describe, expect, it } from "vitest";
import { newSoftware, Software } from "../../../test/software.js";
import { balance } from "../../../test/wallet.js";
import { delivered, fillUp } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { readRef, refOf } from "../sms/sms.ref.js";
import { giveUpOnStuck, sendWaiting } from "../sms/sms.send.js";
import { API_LIMITS, countedAs, phoneOf } from "./api.limits.js";

const parcel = { to: "01712345678", text: "Your order is on its way." };
const send = (software: Software, form: object = {}, once?: string) => software.send("/sms", { ...parcel, ...form }, once ? { "Idempotency-Key": once } : {});
const idOf = (ref: string) => readRef("sms", ref);
/** As if it had been put in line a while ago */
const age = (ref: string, minutes: number, data: object = {}) =>
  prisma.sms.update({ where: { id: idOf(ref) }, data: { createdAt: new Date(Date.now() - minutes * 60_000), ...data } });
const spentBy = async (keyId: string) => (await prisma.apiKey.findUniqueOrThrow({ where: { id: keyId } })).spentToday.toFixed(2);

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

describe("sending an SMS", () => {
  it("answers at once, sends it once and charges for it", async () => {
    const { software, browser, keyId } = await newSoftware();
    const { status, body } = await send(software);
    expect(status).toBe(201);
    expect(body).toEqual({ id: expect.stringMatching(/^sms_[0-9a-f]{32}$/), status: "queued", to: "01712345678", parts: 1, cost: "0.40" });
    await backgroundDone();
    expect(delivered.mock.calls).toEqual([["+8801712345678", parcel.text, null]]);
    expect((await software.read(`/sms/${body.id}`)).body).toMatchObject({ id: body.id, status: "sent", cost: "0.40" });
    expect(await balance(browser)).toBe("99.60");
    expect(await spentBy(keyId)).toBe("0.40");
  });

  it("says in plain words what is wrong with a request", async () => {
    const { software } = await newSoftware();
    const refusal = async (form: object) => {
      const { status, body } = await send(software, form);
      expect(status).toBe(422);
      return body.message as string;
    };
    expect(await refusal({ to: "12345" })).toBe("to must be a Bangladeshi mobile number, like 01712345678");
    expect(await refusal({ to: 1712345678 })).toContain("in quotes");
    expect(await refusal({ text: "" })).toBe("text cannot be empty");
    expect(await refusal({ text: "a".repeat(601) })).toContain("600");
    expect(await refusal({ from: "Bank" })).toContain("from");
    expect((await software.send("/sms", "to=01712345678")).body.message).toContain("Content-Type: application/json");
    expect((await software.send("/sms", parcel, { "Idempotency-Key": "two words" })).body.message).toContain("Idempotency-Key");
    expect((await software.read("/nothing")).body).toMatchObject({ error: "not_found", request_id: expect.any(String) });
    expect(delivered).not.toHaveBeenCalled();
  });

  it("takes the same Idempotency-Key only once, also at the same moment", async () => {
    const { software, browser } = await newSoftware();
    const answers = await Promise.all(Array.from({ length: 5 }, () => send(software, {}, "order-1042")));
    await backgroundDone();
    const later = await send(software, {}, "order-1042");
    expect(new Set([...answers, later].map(({ body }) => body.id)).size).toBe(1);
    expect(later.body.status).toBe("sent");
    expect(delivered).toHaveBeenCalledTimes(1);
    expect(await balance(browser)).toBe("99.60");
    expect((await send(software, { text: "Something else" }, "order-1042")).body).toMatchObject({ error: "once_key_reused" });
  });

  it("keeps the Idempotency-Keys of two customers apart", async () => {
    const [one, two] = [await newSoftware(), await newSoftware()];
    const ids = [await send(one.software, {}, "order-1"), await send(two.software, {}, "order-1")].map(({ body }) => body.id);
    expect(new Set(ids).size).toBe(2);
    expect((await one.software.read(`/sms/${ids[1]}`)).status).toBe(404);
    await backgroundDone();
  });

  it("does not let software send to one phone all day long, and counts only what went in line", async () => {
    const { software, businessId } = await newSoftware("LIVE", { money: "0.40" });
    const caller = { keyId: "", isTest: false, business: { id: businessId, name: "", senderName: null } };
    await fillUp({ ...API_LIMITS.smsPerDay, max: 49 }, phoneOf(caller, "+8801712345678"));
    const answers = await Promise.all(Array.from({ length: 3 }, () => send(software, {}, "order-9")));
    expect(answers.map(({ status }) => status)).toEqual(expect.arrayContaining([201]));
    expect((await send(software, {}, "order-9")).status).toBe(201);
    expect((await send(software)).status).toBe(429);
    expect((await send(software, { to: "01712345679" })).body.error).toBe("not_enough_balance");
  });

  it("refuses when the balance is too low", async () => {
    const { software, keyId } = await newSoftware("LIVE", { money: "0.50" });
    expect((await send(software)).status).toBe(201);
    const { status, body } = await send(software);
    expect([status, body.error]).toEqual([402, "not_enough_balance"]);
    expect(await spentBy(keyId)).toBe("0.40");
    await backgroundDone();
    expect(delivered).toHaveBeenCalledTimes(1);
  });

  it("stops at the daily limit of the key, however many requests come at once", async () => {
    const { software, browser, keyId } = await newSoftware("LIVE", { dailyLimit: 50 });
    // 48.40 of 50 are gone, so four of these fit
    await prisma.apiKey.update({
      where: { id: keyId },
      data: { spentToday: "48.40", spentOn: new Date(new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10)) },
    });
    const answers = await Promise.all(Array.from({ length: 10 }, () => send(software)));
    expect(answers.filter(({ status }) => status === 201)).toHaveLength(4);
    expect(answers.find(({ status }) => status !== 201)?.body.error).toBe("daily_limit");
    expect(await spentBy(keyId)).toBe("50.00");
    expect(await balance(browser)).toBe("98.40");
    await backgroundDone();
  });

  it("starts every day at zero", async () => {
    const { software, browser, keyId } = await newSoftware("LIVE", { dailyLimit: 50 });
    await prisma.apiKey.update({ where: { id: keyId }, data: { spentToday: "50", spentOn: new Date("2026-01-01") } });
    expect((await browser.read(`/api-keys/${keyId}`)).body.data.spentToday).toBe("0.00");
    expect((await send(software)).status).toBe(201);
    expect(await spentBy(keyId)).toBe("0.40");
    await backgroundDone();
  });

  it("answers 429 to too many requests", async () => {
    const { software, businessId } = await newSoftware();
    const isFull = (isTest: boolean) => fillUp(API_LIMITS.requests, countedAs({ business: { id: businessId, name: "", senderName: null }, isTest }));
    await isFull(true);
    expect((await software.read("/balance")).status).toBe(200);
    await isFull(false);
    expect((await send(software)).status).toBe(429);
  });
});

it("finds only what software sent, not a campaign or a code", async () => {
  const { software, businessId, keyId } = await newSoftware();
  const row = { businessId, phone: "+8801712345678", text: "Hi", parts: 1, price: 0, cost: 0 };
  const campaign = await prisma.campaign.create({ data: { businessId, name: "Eid", text: "Hi" } });
  const others = await Promise.all([
    prisma.sms.create({ data: { ...row, campaignId: campaign.id } }),
    prisma.sms.create({ data: { ...row, apiKeyId: keyId, isCode: true } }),
  ]);
  for (const other of others) expect((await software.read(`/sms/${refOf("sms", other)}`)).status).toBe(404);
});

describe("an SMS that does not go out", () => {
  it("gives the money back, on the balance and on the daily limit", async () => {
    delivered.mockResolvedValue({ state: "REFUSED", problem: "BLOCKED" });
    const { software, browser, keyId } = await newSoftware();
    const { body } = await send(software);
    await backgroundDone();
    expect((await software.read(`/sms/${body.id}`)).body).toMatchObject({ status: "failed", cost: "0.00" });
    expect(await balance(browser)).toBe("100.00");
    expect(await spentBy(keyId)).toBe("0.00");
  });

  it("waits for a busy supplier, but not for long", async () => {
    delivered.mockResolvedValue({ state: "BUSY" });
    const { software, browser } = await newSoftware();
    const { body } = await send(software);
    await backgroundDone();
    const state = async () => (await software.read(`/sms/${body.id}`)).body.status;
    expect(await state()).toBe("queued");
    await age(body.id, 1);
    await sendWaiting();
    expect(await state()).toBe("queued");
    await age(body.id, 6);
    // Too late now, also when the supplier has time again
    delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" });
    await sendWaiting();
    expect(delivered.mock.calls.filter(([, text]) => text === parcel.text)).toHaveLength(0);
    expect(await state()).toBe("failed");
    expect(await balance(browser)).toBe("100.00");
  });

  it("does not go out any more when the customer stopped all sending while it waited", async () => {
    const { software, browser } = await newSoftware();
    delivered.mockResolvedValue({ state: "BUSY" });
    const { body } = await send(software, { text: "Stopped in time" });
    await backgroundDone();
    delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" });
    await browser.write("/safety/stop");
    await age(body.id, 1);
    await sendWaiting();
    expect(delivered.mock.calls.filter(([, text]) => text === "Stopped in time")).toHaveLength(0);
    expect(await balance(browser)).toBe("100.00");
  });

  it("is sent by the next round when our server stopped before handing it over", async () => {
    const { software } = await newSoftware();
    const { body } = await send(software);
    await backgroundDone();
    await age(body.id, 1, { status: "QUEUED", claimedAt: null, sentAt: null });
    delivered.mockClear();
    await Promise.all([sendWaiting(), sendWaiting()]);
    expect(delivered.mock.calls.filter(([, text]) => text === parcel.text)).toHaveLength(1);
    expect((await software.read(`/sms/${body.id}`)).body.status).toBe("sent");
  });

  it("is never sent again when nobody knows whether it went out", async () => {
    const { software, browser } = await newSoftware();
    const { body } = await send(software);
    await backgroundDone();
    await age(body.id, 11, { status: "SENDING", claimedAt: new Date(Date.now() - 11 * 60_000) });
    delivered.mockClear();
    await giveUpOnStuck();
    await giveUpOnStuck();
    expect(delivered).not.toHaveBeenCalled();
    expect((await software.read(`/sms/${body.id}`)).body.status).toBe("failed");
    expect(await balance(browser)).toBe("100.00");
  });
});

describe("a test key", () => {
  it("sends nothing and costs nothing, but answers the same", async () => {
    const { software, browser } = await newSoftware("TEST", { money: "0" });
    const { status, body } = await send(software);
    expect(status).toBe(201);
    expect(body).toMatchObject({ id: expect.stringMatching(/^sms_test_/), status: "queued", parts: 1, cost: "0.00" });
    await backgroundDone();
    expect((await software.read(`/sms/${body.id}`)).body.status).toBe("sent");
    expect(delivered).not.toHaveBeenCalled();
    expect(await balance(browser)).toBe("0.00");
  });

  it("comes to an end for today, while a live key goes on", async () => {
    const { software, browser, businessId } = await newSoftware();
    const { key } = (await browser.write("/api-keys", { kind: "TEST", name: "Tests" })).body.data as { key: string };
    await fillUp(API_LIMITS.testsPerDay, `test:${businessId}`);
    expect((await send(new Software(key))).status).toBe(429);
    expect((await new Software(key).read("/balance")).status).toBe(200);
    expect((await send(software)).status).toBe(201);
  });

  it("fails for a number that ends in 0000, to try that too", async () => {
    const { software } = await newSoftware("TEST");
    const { body } = await send(software, { to: "01712340000" });
    await backgroundDone();
    expect((await software.read(`/sms/${body.id}`)).body.status).toBe("failed");
  });

  it("cannot see what a live key sent", async () => {
    const { software, browser } = await newSoftware();
    const { key } = (await browser.write("/api-keys", { kind: "TEST", name: "Tests" })).body.data as { key: string };
    const { body } = await send(software);
    await backgroundDone();
    expect((await new Software(key).read(`/sms/${body.id}`)).status).toBe(404);
  });
});
