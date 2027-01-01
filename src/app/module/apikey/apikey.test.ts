import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../../app.js";
import { HERE, newSoftware, Software } from "../../../test/software.js";
import { fillUp, newCustomer, PASSWORD, type Browser } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import { WRONG_KEY_LIMIT } from "../../middleware/checkKey.js";
import type { KeyView } from "./apikey.interface.js";
import { KEY_LIMITS } from "./apikey.limits.js";

const live = { kind: "LIVE", name: "Shop website", allowedIps: ["103.0.113.10"], dailyLimit: 300, password: PASSWORD };
const keysOf = async (browser: Browser) => (await browser.read("/api-keys")).body.data as KeyView[];

describe("making a key", () => {
  it("shows the key once and never again", async () => {
    const { browser, businessId } = await newCustomer();
    const { status, body } = await browser.write("/api-keys", live);
    expect(status).toBe(201);
    expect(body.data.key).toMatch(/^sk_live_[A-Za-z0-9]{40}$/);

    const [key] = await keysOf(browser);
    expect(key).toMatchObject({ name: "Shop website", kind: "LIVE", ending: body.data.key.slice(-4), dailyLimit: "300.00", spentToday: "0.00", enabled: true });
    const stored = JSON.stringify(await prisma.apiKey.findMany({ where: { businessId } }));
    expect(stored).not.toContain(body.data.key);
    expect(JSON.stringify(key)).not.toContain("hash");
  });

  it("ties a live key to servers and a daily limit, a test key to nothing", async () => {
    const { browser } = await newCustomer();
    const make = async (form: object) => (await browser.write("/api-keys", form)).status;
    expect(await make({ ...live, allowedIps: [] })).toBe(400);
    expect(await make({ ...live, allowedIps: ["103.0.113"] })).toBe(400);
    expect(await make({ ...live, allowedIps: ["shop.example.com"] })).toBe(400);
    expect(await make({ ...live, dailyLimit: 10 })).toBe(400);
    expect(await make({ kind: "LIVE", name: "No guards" })).toBe(400);
    expect(await make({ ...live, name: " " })).toBe(400);
    expect(await make({ kind: "TEST", name: "For testing" })).toBe(201);
    const [key] = await keysOf(browser);
    expect(key).toMatchObject({ kind: "TEST", allowedIps: [], dailyLimit: null });
  });

  it("stops after too many", async () => {
    const { browser, businessId } = await newCustomer();
    await fillUp(KEY_LIMITS.create, businessId);
    expect((await browser.write("/api-keys", live)).body.code).toBe("TOO_MANY_TRIES");
  });
});

describe("changing a key", () => {
  it("takes a new name, other servers and another limit", async () => {
    const { browser, keyId, software } = await newSoftware();
    expect((await software.read("/balance")).status).toBe(200);
    expect((await browser.change(`/api-keys/${keyId}`, { name: "New shop", allowedIps: ["103.0.113.24"], dailyLimit: 500, password: PASSWORD })).status).toBe(
      200,
    );
    expect((await browser.read(`/api-keys/${keyId}`)).body.data).toMatchObject({ name: "New shop", allowedIps: ["103.0.113.24"], dailyLimit: "500.00" });
    expect((await software.read("/balance")).status).toBe(403);
  });

  it("keeps a test key free of guards", async () => {
    const { browser, keyId } = await newSoftware("TEST");
    await browser.change(`/api-keys/${keyId}`, { name: "Tests", allowedIps: ["103.0.113.24"], dailyLimit: 500 });
    expect((await browser.read(`/api-keys/${keyId}`)).body.data).toMatchObject({ name: "Tests", allowedIps: [], dailyLimit: null });
  });

  it("turns off and on at once", async () => {
    const { browser, keyId, software } = await newSoftware();
    await browser.write(`/api-keys/${keyId}/turn`, { on: false });
    expect((await software.read("/balance")).body).toMatchObject({ error: "key_wrong" });
    await browser.write(`/api-keys/${keyId}/turn`, { on: true, password: PASSWORD });
    expect((await software.read("/balance")).status).toBe(200);
  });

  it("can always be turned off, however often it was changed", async () => {
    const { browser, businessId, keyId } = await newSoftware();
    await fillUp(KEY_LIMITS.change, businessId);
    expect((await browser.write(`/api-keys/${keyId}/turn`, { on: false })).status).toBe(200);
    expect((await browser.write(`/api-keys/${keyId}/turn`, { on: true, password: PASSWORD })).body.code).toBe("TOO_MANY_TRIES");
  });

  it("can be removed for good, and what it sent stays", async () => {
    const { browser, businessId, keyId, software } = await newSoftware();
    await software.send("/sms", { to: "01712345678", text: "Hi" });
    const { browser: stranger } = await newCustomer();
    expect((await stranger.remove(`/api-keys/${keyId}`)).status).toBe(404);
    expect((await browser.remove(`/api-keys/${keyId}`)).status).toBe(200);
    expect((await browser.remove(`/api-keys/${keyId}`)).status).toBe(404);
    expect((await software.read("/balance")).status).toBe(401);
    expect(await keysOf(browser)).toEqual([]);
    for (const path of ["", "/report"]) expect((await browser.read(`/api-keys/${keyId}${path}`)).status).toBe(404);
    expect((await browser.write(`/api-keys/${keyId}/turn`, { on: true, password: PASSWORD })).status).toBe(404);
    expect(await prisma.sms.count({ where: { businessId, apiKeyId: keyId } })).toBe(1);
  });

  it("needs the password to open a live key up, but not to shut it", async () => {
    const { browser, keyId } = await newSoftware();
    const change = { name: "Shop", allowedIps: ["103.0.113.24"], dailyLimit: 100_000 };
    for (const [password, code] of [
      [undefined, "VALIDATION_FAILED"],
      ["not-the-password-9", "WRONG_PASSWORD"],
    ]) {
      expect((await browser.write("/api-keys", { ...live, password })).body.code).toBe(code);
      expect((await browser.change(`/api-keys/${keyId}`, { ...change, password })).body.code).toBe(code);
      expect((await browser.write(`/api-keys/${keyId}/turn`, { on: true, password })).body.code).toBe(code);
    }
    expect((await keysOf(browser)).map(({ dailyLimit }) => dailyLimit)).toEqual(["300.00"]);
    expect((await browser.write(`/api-keys/${keyId}/turn`, { on: false })).status).toBe(200);
  });

  it("hides the keys of another customer", async () => {
    const { keyId } = await newSoftware();
    const { browser } = await newCustomer();
    expect(await keysOf(browser)).toEqual([]);
    for (const answer of [
      await browser.read(`/api-keys/${keyId}`),
      await browser.change(`/api-keys/${keyId}`, { name: "Mine" }),
      await browser.write(`/api-keys/${keyId}/turn`, { on: false }),
    ])
      expect(answer.body.code).toBe("NOT_FOUND");
  });
});

describe("using a key", () => {
  it("refuses a missing, made-up or half key", async () => {
    const { software } = await newSoftware();
    for (const key of ["", "hello", software.key.slice(0, -1), `${software.key.slice(0, -4)}aaaa`, software.key.replace("live", "test")])
      expect((await new Software(key).read("/balance")).body).toMatchObject({ error: "key_wrong" });
  });

  it("works only from its own servers and says which address it saw", async () => {
    const { software } = await newSoftware("LIVE", { allowedIps: ["103.0.113.10"] });
    const { status, body } = await software.read("/balance");
    expect(status).toBe(403);
    expect(body.message).toContain(HERE);
    expect((await (await newSoftware("LIVE", { allowedIps: ["103.0.113.10", HERE] })).software.read("/balance")).status).toBe(200);
  });

  it("does not believe a header about where a request comes from", async () => {
    const { software } = await newSoftware("LIVE", { allowedIps: ["103.0.113.10"] });
    expect((await software.read("/balance").set("X-Forwarded-For", "103.0.113.10").set("X-Client-Ip", "103.0.113.10")).status).toBe(403);
  });

  it("shuts a suspended customer out", async () => {
    const { software, userId } = await newSoftware();
    await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
    expect((await software.read("/balance")).body).toMatchObject({ error: "account_suspended" });
  });

  it("remembers when it was last used", async () => {
    const { browser, keyId, software } = await newSoftware();
    expect((await browser.read(`/api-keys/${keyId}`)).body.data.lastUsedAt).toBeNull();
    await software.read("/balance");
    expect((await browser.read(`/api-keys/${keyId}`)).body.data.lastUsedAt).not.toBeNull();
  });

  it("is of no use on the panel, and a login is of no use here", async () => {
    const { software, browser } = await newSoftware();
    expect((await request(app).get("/api/v1/wallet").set("Authorization", `Bearer ${software.key}`)).status).toBe(401);
    const cookie = [...browser.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    expect((await request(app).get("/v1/balance").set("Cookie", cookie)).status).toBe(401);
  });

  it("slows down someone who tries many keys", async () => {
    // Everyone in these tests has the same address, so the counter is put back right after
    await fillUp(WRONG_KEY_LIMIT, HERE);
    const answer = await new Software("sk_live_wrong").read("/balance");
    await prisma.throttle.deleteMany({ where: { key: { startsWith: `${WRONG_KEY_LIMIT.name}:` } } });
    expect(answer.status).toBe(429);
    expect(Number(answer.headers["retry-after"])).toBeGreaterThan(0);
  });
});
