import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newSoftware, Software } from "../../../test/software.js";
import { wav } from "../../../test/sound.js";
import { newVoice } from "../../../test/voice.js";
import { balance, giveMoney } from "../../../test/wallet.js";
import { called } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import type { CallResult } from "../../lib/call.js";
import { startOfDhakaDay } from "../../lib/daytime.js";
import { prisma } from "../../lib/prisma.js";
import { callWaiting } from "../call/call.send.js";
import { readRef } from "../sms/sms.ref.js";

const order = { to: "01712345678", voice: "Order confirm", keys: { "1": "confirm", "2": "cancel" } };
const ring = (software: Software, form: object = {}, once?: string) => software.send("/calls", { ...order, ...form }, once ? { "Idempotency-Key": once } : {});
const end = (pressed: string | null, answered = true): CallResult => ({
  state: "TAKEN",
  supplierRef: "test",
  end: { answered, seconds: answered ? 21.4 : 0, pressed },
});
const atHour = (hour: number) => vi.setSystemTime(startOfDhakaDay().getTime() + hour * 3_600_000);

/** A customer with money, a live key and an approved recording */
async function shop(form: Parameters<typeof newSoftware>[1] = {}) {
  const customer = await newSoftware("LIVE", form);
  await newVoice(customer.businessId);
  return customer;
}

beforeEach(() => {
  // These calls depend on the time of the day
  vi.useFakeTimers({ toFake: ["Date"] });
  atHour(11);
  called.mockReset().mockResolvedValue(end("1"));
});
afterEach(() => void vi.useRealTimers());

describe("calling someone", () => {
  it("answers at once, calls once and says which key was pressed", async () => {
    const { software, browser, keyId } = await shop();
    const { status, body } = await ring(software);
    expect(status).toBe(201);
    expect(body).toEqual({
      ...{ id: expect.stringMatching(/^call_[0-9a-f]{32}$/), status: "queued", to: "01712345678" },
      ...{ key: null, action: null, seconds: null, cost: "0.60" },
    });
    await backgroundDone();
    expect(called.mock.calls).toEqual([[{ id: readRef("call", body.id), to: "+8801712345678", sound: wav(), keys: ["1", "2"], maxSeconds: 60 }]]);
    expect((await software.read(`/calls/${body.id}`)).body).toEqual({ ...body, status: "answered", key: "1", action: "confirm", seconds: 21 });
    expect(await balance(browser)).toBe("99.40");
    expect((await prisma.apiKey.findUniqueOrThrow({ where: { id: keyId } })).spentToday.toFixed(2)).toBe("0.60");
  });

  it("says so when the recording is deleted in the same moment", async () => {
    const { software, browser, businessId } = await shop();
    const removing = prisma.$transaction(async (tx) => {
      await tx.voice.deleteMany({ where: { businessId } });
      await new Promise((done) => setTimeout(done, 400));
    });
    const { body } = await ring(software);
    await removing;
    expect(body.error).toBe("voice_not_ready");
    expect(await balance(browser)).toBe("100.00");
  });

  it("gives the money back when nobody picks up or the number cannot be called", async () => {
    const { software, browser, keyId } = await shop();
    called.mockResolvedValueOnce(end(null, false)).mockResolvedValueOnce({ state: "REFUSED", problem: "OFF" }).mockRejectedValueOnce(new Error("timeout"));
    const states = [];
    for (const to of ["01712345671", "01712345672", "01712345673"]) {
      const { body } = await ring(software, { to });
      await backgroundDone();
      states.push((await software.read(`/calls/${body.id}`)).body);
    }
    expect(states).toMatchObject([
      { status: "no_answer", cost: "0.00" },
      { status: "failed", cost: "0.00" },
      { status: "failed", cost: "0.00" },
    ]);
    expect(await balance(browser)).toBe("100.00");
    expect((await prisma.apiKey.findUniqueOrThrow({ where: { id: keyId } })).spentToday.toFixed(2)).toBe("0.00");
  });

  it("takes the same Idempotency-Key only once, also at the same moment", async () => {
    const { software, browser } = await shop();
    const answers = await Promise.all(Array.from({ length: 5 }, () => ring(software, {}, "order-7")));
    await backgroundDone();
    const later = await ring(software, { keys: { "2": "cancel", "1": "confirm" } }, "order-7");
    expect(new Set([...answers, later].map(({ body }) => body.id)).size).toBe(1);
    expect(called).toHaveBeenCalledTimes(1);
    expect(await balance(browser)).toBe("99.40");
    for (const other of [{ to: "01712345679" }, { keys: { "1": "yes" } }, { voice: "Another one" }])
      expect((await ring(software, other, "order-7")).body.error).toBe("once_key_reused");
  });

  it("plays only a recording we have approved", async () => {
    const { software, businessId } = await shop();
    await newVoice(businessId, { name: "New one", status: "WAITING" });
    const other = await newSoftware();
    await newVoice(other.businessId, { name: "Of someone else" });
    for (const voice of ["New one", "Of someone else", "Nothing"]) expect((await ring(software, { voice })).body.error).toBe("voice_not_ready");
    expect((await ring(software, { voice: "New one" })).body.message).toContain("not approved yet");
    expect(called).not.toHaveBeenCalled();
  });

  it("wakes nobody up, and says when to try again", async () => {
    const { software, browser } = await shop();
    for (const [hour, wait] of [
      [8, 1],
      [21, 12],
    ] as const) {
      atHour(hour);
      const { status, body, headers } = await ring(software);
      expect([status, body.error]).toEqual([403, "night"]);
      expect(Number(headers["retry-after"])).toBe(wait * 3600);
    }
    expect(await balance(browser)).toBe("100.00");
  });

  it("does not call someone who asked to stop, or the same phone all day long", async () => {
    const { software, browser } = await shop();
    await browser.write("/contacts/stopped", { phone: "01712345670" });
    expect((await ring(software, { to: "01712345670" })).body.error).toBe("person_stopped");
    for (let i = 0; i < 10; i++) expect((await ring(software)).status).toBe(201);
    expect((await ring(software)).status).toBe(429);
    expect((await ring(software, { to: "01712345679" })).status).toBe(201);
    await backgroundDone();
    expect(called).toHaveBeenCalledTimes(11);
  });

  it("counts only calls that were made", async () => {
    const { software, businessId } = await shop({ money: "0" });
    for (let i = 0; i < 10; i++) expect((await ring(software)).body.error).toBe("not_enough_balance");
    await giveMoney(businessId, "6");
    // Four of these five lose, and none of them used up a call
    await Promise.all(Array.from({ length: 5 }, () => ring(software, {}, "order-8")));
    for (let i = 0; i < 9; i++) expect((await ring(software)).status).toBe(201);
    expect((await ring(software)).status).toBe(429);
    await backgroundDone();
  });

  it("stops at the balance and at the daily limit", async () => {
    const { software } = await shop({ money: "1" });
    expect((await ring(software)).status).toBe(201);
    expect((await ring(software)).body.error).toBe("not_enough_balance");
    const limited = await shop({ dailyLimit: 50 });
    await prisma.apiKey.updateMany({ where: { id: limited.keyId }, data: { dailyLimit: 1 } });
    expect((await ring(limited.software)).status).toBe(201);
    expect((await ring(limited.software)).body.error).toBe("daily_limit");
    await backgroundDone();
  });

  it("says in plain words what is wrong with a request", async () => {
    const { software } = await shop();
    const refusal = async (form: object) => {
      const { status, body } = await ring(software, form);
      expect(status).toBe(422);
      return body.message as string;
    };
    expect(await refusal({ to: "12345" })).toContain("to must be a Bangladeshi mobile number");
    for (const voice of [5, "", "Order\u0000confirm"]) expect(await refusal({ voice })).toBe("voice must be the name of a recording");
    for (const keys of [["confirm"], { "10": "confirm" }, { a: "confirm" }, { "1": 5 }, { "1": "" }, { "1": "a\u0000b" }, { "1": "a\ud800" }])
      expect(await refusal({ keys })).toContain("must look like");
    expect(await refusal({ keys: { "1": "x".repeat(31) } })).toContain("30");
  });
});

describe("a call that has to wait", () => {
  const age = (ref: string, minutes: number) =>
    prisma.call.update({ where: { id: readRef("call", ref) }, data: { createdAt: new Date(Date.now() - minutes * 60_000) } });

  it("is made when a line is free again, but not much later", async () => {
    const { software, browser } = await shop();
    called.mockResolvedValue({ state: "BUSY" });
    const [soon, late] = [(await ring(software)).body, (await ring(software, { to: "01712345679" })).body];
    await backgroundDone();
    expect((await software.read(`/calls/${soon.id}`)).body.status).toBe("queued");
    await Promise.all([age(soon.id, 1), age(late.id, 6)]);
    called.mockReset().mockResolvedValue(end("2"));
    await Promise.all([callWaiting(), callWaiting()]);
    expect(called).toHaveBeenCalledTimes(1);
    expect((await software.read(`/calls/${soon.id}`)).body).toMatchObject({ status: "answered", action: "cancel" });
    expect((await software.read(`/calls/${late.id}`)).body.status).toBe("failed");
    expect(await balance(browser)).toBe("99.40");
  });

  it("is not made any more when the customer stops all sending", async () => {
    const { software, browser } = await shop();
    called.mockResolvedValue({ state: "BUSY" });
    const { body } = await ring(software);
    await backgroundDone();
    await browser.write("/safety/stop");
    await age(body.id, 1);
    called.mockClear();
    await callWaiting();
    expect(called).not.toHaveBeenCalled();
    expect(await balance(browser)).toBe("100.00");
  });
});

describe("a call that waited too long to be allowed", () => {
  /** A call that found all lines busy, and is tried again a minute later */
  async function tryAgain(customer: Awaited<ReturnType<typeof shop>>, before: () => Promise<unknown>) {
    called.mockResolvedValue({ state: "BUSY" });
    const { body } = await ring(customer.software);
    await backgroundDone();
    await prisma.call.update({ where: { id: readRef("call", body.id) }, data: { createdAt: new Date(Date.now() - 60_000) } });
    called.mockClear();
    await before();
    await callWaiting();
    expect(called).not.toHaveBeenCalled();
    expect((await customer.software.read(`/calls/${body.id}`)).body).toMatchObject({ status: "failed", cost: "0.00" });
    expect(await balance(customer.browser)).toBe("100.00");
  }

  it("is not made after 9 PM", async () => {
    const customer = await shop();
    vi.setSystemTime(startOfDhakaDay().getTime() + 21 * 3_600_000 - 30_000);
    await tryAgain(customer, async () => vi.setSystemTime(Date.now() + 60_000));
  });

  it("is not made to someone who asked to stop in the meantime", async () => {
    const customer = await shop();
    await tryAgain(customer, () => customer.browser.write("/contacts/stopped", { phone: order.to }));
  });
});

describe("a test key", () => {
  it("calls nobody, at any time, and the end of the number says what happens", async () => {
    atHour(2);
    const { software, browser } = await newSoftware("TEST", { money: "0" });
    const becomes = async (to: string) => {
      const { body } = await ring(software, { to, voice: "Any name" });
      expect(body).toMatchObject({ id: expect.stringMatching(/^call_test_/), status: "queued", cost: "0.00" });
      await backgroundDone();
      const { status, action } = (await software.read(`/calls/${body.id}`)).body;
      return [status, action];
    };
    expect(await becomes("01712345671")).toEqual(["answered", "confirm"]);
    expect(await becomes("01712345672")).toEqual(["answered", "cancel"]);
    expect(await becomes("01712345675")).toEqual(["answered", null]);
    expect(await becomes("01712345670")).toEqual(["no_answer", null]);
    expect(await becomes("01712340000")).toEqual(["failed", null]);
    expect(called).not.toHaveBeenCalled();
    expect(await balance(browser)).toBe("0.00");
  });

  it("cannot see what a live key did", async () => {
    const { software, browser } = await shop();
    const { key } = (await browser.write("/api-keys", { kind: "TEST", name: "Tests" })).body.data as { key: string };
    const { body } = await ring(software);
    await backgroundDone();
    expect((await new Software(key).read(`/calls/${body.id}`)).status).toBe(404);
    expect((await (await newSoftware()).software.read(`/calls/${body.id}`)).status).toBe(404);
  });
});
