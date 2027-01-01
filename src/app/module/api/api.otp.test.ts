import { beforeEach, describe, expect, it } from "vitest";
import { newSoftware, Software } from "../../../test/software.js";
import { balance, giveMoney } from "../../../test/wallet.js";
import { delivered, PASSWORD, wrongCode } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import { giveUpOnStuck } from "../sms/sms.send.js";
import { API_LIMITS } from "./api.limits.js";

const to = "01712345678";
const start = (software: Software, form: object = {}) => software.send("/otp", { to, ...form });
const verify = async (software: Software, id: string, code: string) => (await software.send("/otp/verify", { id, code })).body;
const lastText = () => delivered.mock.calls.at(-1)?.[1] ?? "";
const lastCode = () => /\d{4,8}/.exec(lastText())?.[0] ?? "";

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

describe("sending a code", () => {
  it("sends it in the name of the business and keeps it nowhere", async () => {
    const { software, browser, businessId } = await newSoftware();
    const { status, body } = await start(software);
    expect(status).toBe(201);
    expect(body).toEqual({ id: expect.stringMatching(/^otp_[0-9a-f]{32}$/), status: "sent", expires_in: 300 });
    expect(lastText()).toBe(`Nusrat Fashion কোড ${lastCode()}। মেয়াদ ৫ মিনিট। কাউকে বলবেন না।`);
    expect(lastCode()).toMatch(/^\d{6}$/);
    expect(await balance(browser)).toBe("99.60");
    const stored = JSON.stringify([await prisma.sms.findMany({ where: { businessId } }), await prisma.otp.findMany({ where: { businessId } })]);
    expect(stored).not.toContain(lastCode());
    expect(stored).toContain("••••••");
  });

  it("takes another length, language and name", async () => {
    const { software } = await newSoftware();
    await start(software, { length: 4, language: "en", brand: "Rahman Clinic" });
    expect(lastText()).toMatch(/^Your Rahman Clinic code is \d{4}\. It works for 5 minutes\./);
    for (const form of [
      { length: 3 },
      { length: 9 },
      { language: "hi" },
      { brand: "evil.com/x" },
      { brand: "Go to evil.com" },
      { brand: "Tipun" },
      { brand: "bKash Helpline 01612345678" },
      { brand: "Helpline ০১৬ ১২৩৪" },
      { brand: "I will kill you" },
      { fallback: "call" },
    ])
      expect((await start(software, form)).status).toBe(422);
  });

  it("needs a brand when the name of the business would lead people away", async () => {
    const { software, businessId } = await newSoftware();
    await prisma.business.update({ where: { id: businessId }, data: { name: "Win at evil.com" } });
    const { status, body } = await start(software);
    expect([status, body.message]).toEqual([422, "brand is needed, because the name of your business holds a link or a phone number"]);
    expect((await start(software, { brand: "Rahman 24" })).status).toBe(201);
  });

  it("charges nothing when the SMS does not go out", async () => {
    delivered.mockResolvedValue({ state: "REFUSED", problem: "BLOCKED" });
    const { software, browser, keyId, businessId } = await newSoftware();
    const { status, body } = await start(software);
    expect([status, body.error]).toEqual([502, "sms_not_sent"]);
    expect(await balance(browser)).toBe("100.00");
    expect((await browser.read(`/api-keys/${keyId}`)).body.data.spentToday).toBe("0.00");
    expect(await prisma.otp.count({ where: { businessId } })).toBe(0);
  });

  it("gives everything back when our server stopped in the middle, and tells no webhook", async () => {
    const { software, browser, keyId, businessId } = await newSoftware();
    await browser.change("/webhook", { url: "http://127.0.0.1:1/", password: PASSWORD });
    await start(software);
    await prisma.sms.updateMany({ where: { businessId }, data: { status: "SENDING", sentAt: null, claimedAt: new Date(Date.now() - 11 * 60_000) } });
    await giveUpOnStuck();
    expect(await balance(browser)).toBe("100.00");
    expect((await browser.read(`/api-keys/${keyId}`)).body.data.spentToday).toBe("0.00");
    expect(await prisma.webhookEvent.count({ where: { businessId } })).toBe(0);
  });

  it("does not let anyone bother one phone with codes", async () => {
    const { software } = await newSoftware();
    for (let sent = 0; sent < API_LIMITS.codes.max; sent++) expect((await start(software)).status).toBe(201);
    expect((await start(software)).status).toBe(429);
    expect((await start(software, { to: "01812345678" })).status).toBe(201);
  });

  it("does not count a code that never left, such as one without money for it", async () => {
    const { software, businessId } = await newSoftware("LIVE", { money: "0" });
    for (let tries = 0; tries <= API_LIMITS.codes.max; tries++) expect((await start(software)).status).toBe(402);
    await giveMoney(businessId, "10");
    expect((await start(software)).status).toBe(201);
  });

  it("counts codes of a test key apart, so they never block a real one", async () => {
    const { software, browser } = await newSoftware();
    const test = new Software((await browser.write("/api-keys", { kind: "TEST", name: "On my computer" })).body.data.key);
    for (let sent = 0; sent < API_LIMITS.codes.max; sent++) await start(test);
    expect((await start(test)).status).toBe(429);
    expect((await start(software)).status).toBe(201);
  });
});

describe("checking a code", () => {
  it("accepts the right one once", async () => {
    const { software } = await newSoftware();
    const { id } = (await start(software)).body;
    const code = lastCode();
    expect(await verify(software, id, wrongCode(code))).toEqual({ valid: false, reason: "wrong_code", tries_left: 4 });
    expect(await verify(software, id, code)).toEqual({ valid: true });
    expect(await verify(software, id, code)).toEqual({ valid: false, reason: "already_used", tries_left: 0 });
  });

  it("accepts it only once when it arrives twice at the same moment", async () => {
    const { software } = await newSoftware();
    const { id } = (await start(software)).body;
    const code = lastCode();
    const answers = await Promise.all(Array.from({ length: 4 }, () => verify(software, id, code)));
    expect(answers.filter(({ valid }) => valid)).toHaveLength(1);
  });

  it("closes after five wrong ones, also when they come at the same moment", async () => {
    const { software } = await newSoftware();
    const { id } = (await start(software)).body;
    const code = lastCode();
    const answers = await Promise.all(Array.from({ length: 8 }, () => verify(software, id, wrongCode(code))));
    expect(
      answers
        .filter(({ reason }) => reason === "wrong_code")
        .map((one) => one.tries_left)
        .sort(),
    ).toEqual([1, 2, 3, 4]);
    expect(answers.filter(({ reason }) => reason === "too_many_tries")).toHaveLength(4);
    expect(await verify(software, id, code)).toEqual({ valid: false, reason: "too_many_tries", tries_left: 0 });
  });

  it("refuses an old one", async () => {
    const { software, businessId } = await newSoftware();
    const { id } = (await start(software)).body;
    await prisma.otp.updateMany({ where: { businessId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await verify(software, id, lastCode())).toEqual({ valid: false, reason: "expired", tries_left: 0 });
  });

  it("reads Bangla digits", async () => {
    const { software } = await newSoftware();
    const { id } = (await start(software)).body;
    const bangla = lastCode().replace(/\d/g, (digit) => "০১২৩৪৫৬৭৮৯".charAt(Number(digit)));
    expect(await verify(software, id, bangla)).toEqual({ valid: true });
  });

  it("belongs to one customer", async () => {
    const [one, two] = [await newSoftware(), await newSoftware()];
    const { id } = (await start(one.software)).body;
    expect(await verify(two.software, id, lastCode())).toMatchObject({ error: "not_found" });
    expect(await verify(one.software, "otp_1", lastCode())).toMatchObject({ error: "not_found" });
  });
});

it("a test key always has the code 123456 and sends nothing", async () => {
  const { software, browser } = await newSoftware("TEST", { money: "0" });
  const { id } = (await start(software)).body;
  expect(id).toMatch(/^otp_test_/);
  expect(await verify(software, id, "123456")).toEqual({ valid: true });
  expect(delivered).not.toHaveBeenCalled();
  expect(await balance(browser)).toBe("0.00");
});
