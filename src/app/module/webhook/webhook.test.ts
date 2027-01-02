import { createHmac } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { createServer as createLine, type AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { newSoftware } from "../../../test/software.js";
import { balance } from "../../../test/wallet.js";
import { Browser, delivered, fillUp, newCustomer, PASSWORD } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { giveUpOnStuck } from "../sms/sms.send.js";
import { deliverDue } from "./webhook.events.js";
import { WEBHOOK_LIMITS } from "./webhook.limits.js";

/** The server of a customer. It keeps what it gets and answers what a test wants. */
let got: { headers: IncomingHttpHeaders; body: string; path: string }[] = [];
let answer = 200;
const shop = createServer((request, response) => {
  let body = "";
  request.on("data", (part) => (body += part));
  request.on("end", () => {
    got.push({ headers: request.headers, body, path: request.url ?? "" });
    response.writeHead(answer, { Location: "/elsewhere" }).end("ok");
  });
});
let url = "";

beforeAll(async () => {
  await new Promise<void>((ready) => shop.listen(0, "127.0.0.1", ready));
  url = `http://127.0.0.1:${(shop.address() as AddressInfo).port}/hooks/tipun`;
});
afterAll(() => shop.close());
beforeEach(() => {
  got = [];
  answer = 200;
  delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" });
});

const save = async (browser: Browser, address = url) => (await browser.change("/webhook", { url: address, password: PASSWORD })).body;
const round = async () => {
  await backgroundDone();
  await deliverDue();
  await backgroundDone();
};
/** What a customer's software does with the header */
const isSignedWith = (secret: string, { headers, body }: (typeof got)[number]) => {
  const [time, ...marks] = String(headers["x-signature"]).split(",");
  return marks.includes(
    `v1=${createHmac("sha256", secret)
      .update(`${time?.slice(2)}.${body}`)
      .digest("hex")}`,
  );
};

describe("setting it up", () => {
  it("shows the secret once and stores it encrypted", async () => {
    const { browser, businessId } = await newCustomer();
    expect((await browser.read("/webhook")).body.data).toBeNull();
    const { data } = await save(browser);
    expect(data.secret).toMatch(/^whsec_[A-Za-z0-9]{40}$/);
    expect((await browser.read("/webhook")).body.data).toMatchObject({ url, ending: data.secret.slice(-4), lastAt: null });
    expect(JSON.stringify(await prisma.webhook.findUnique({ where: { businessId } }))).not.toContain(data.secret);
    expect((await save(browser, `${url}/new`)).data.secret).toBeNull();
    expect((await browser.read("/webhook")).body.data.url).toBe(`${url}/new`);
  });

  it("refuses what is no web address", async () => {
    const { browser } = await newCustomer();
    for (const address of [
      "shop.example.com",
      "ftp://shop.example.com",
      "javascript:alert(1)",
      "https://a:b@shop.example.com",
      "https://shop.example.com/a\u0000b",
      "",
    ])
      expect((await save(browser, address)).code).toBe("VALIDATION_FAILED");
  });

  it("needs the password for another address or secret, but not to take it away", async () => {
    const { browser } = await newCustomer();
    await save(browser);
    const password = "not-the-password-9";
    expect((await browser.change("/webhook", { url: `${url}/thief`, password })).body.code).toBe("WRONG_PASSWORD");
    expect((await browser.write("/webhook/secret", { password })).body.code).toBe("WRONG_PASSWORD");
    expect((await browser.write("/webhook/secret")).body.code).toBe("VALIDATION_FAILED");
    expect((await browser.read("/webhook")).body.data.url).toBe(url);
    expect((await browser.remove("/webhook")).status).toBe(200);
  });

  it("belongs to one customer and goes away with its messages", async () => {
    const [one, two] = [await newCustomer(), await newCustomer()];
    await save(one.browser);
    expect((await two.browser.read("/webhook")).body.data).toBeNull();
    expect((await two.browser.remove("/webhook")).body.code).toBe("NOT_FOUND");
    expect((await two.browser.write("/webhook/secret", { password: PASSWORD })).body.code).toBe("NOT_FOUND");
    expect((await one.browser.remove("/webhook")).status).toBe(200);
    expect((await one.browser.read("/webhook")).body.data).toBeNull();
  });
});

describe("the test button", () => {
  it("says how the customer's server answered", async () => {
    const { browser } = await newCustomer();
    const { secret } = (await save(browser)).data;
    expect((await browser.write("/webhook/test")).body.data).toEqual({ status: 200 });
    expect(JSON.parse(got[0]?.body ?? "")).toMatchObject({ event: "webhook.test" });
    expect(got[0] && isSignedWith(secret, got[0])).toBe(true);
    answer = 500;
    expect((await browser.write("/webhook/test")).body.data).toEqual({ status: 500 });
    expect((await browser.read("/webhook")).body.data).toMatchObject({ lastStatus: 500, lastAt: expect.any(String) });
  });

  it("does not follow a redirect", async () => {
    const { browser } = await newCustomer();
    await save(browser);
    answer = 302;
    expect((await browser.write("/webhook/test")).body.data).toEqual({ status: 302 });
    expect(got).toHaveLength(1);
  });

  it("says so when nobody answers", async () => {
    const { browser } = await newCustomer();
    await save(browser, "http://127.0.0.1:1/");
    expect((await browser.write("/webhook/test")).body.data).toEqual({ status: null });
  });

  it("does not wait forever for a server that changes the subject", async () => {
    const strange = createLine((line) =>
      line.on("error", () => undefined).write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: other\r\n\r\n"),
    );
    await new Promise<void>((ready) => strange.listen(0, "127.0.0.1", ready));
    const { browser } = await newCustomer();
    await save(browser, `http://127.0.0.1:${(strange.address() as AddressInfo).port}/`);
    expect((await browser.write("/webhook/test")).body.data).toEqual({ status: null });
    strange.close();
  });

  it("cannot be pressed forever", async () => {
    const { browser, businessId } = await newCustomer();
    await save(browser);
    await fillUp(WEBHOOK_LIMITS.test, businessId);
    expect((await browser.write("/webhook/test")).status).toBe(429);
  });
});

it("a new secret signs together with the old one for a day", async () => {
  const { browser, businessId } = await newCustomer();
  const { secret: old } = (await save(browser)).data;
  const { secret } = (await browser.write("/webhook/secret", { password: PASSWORD })).body.data;
  await browser.write("/webhook/test");
  expect(got.map((message) => [isSignedWith(old, message), isSignedWith(secret, message)])).toEqual([[true, true]]);
  expect((await browser.write("/webhook/secret", { password: PASSWORD })).body.code).toBe("SECRET_JUST_CHANGED");
  await prisma.webhook.update({ where: { businessId }, data: { oldSecretUntil: new Date(Date.now() - 1000) } });
  await browser.write("/webhook/test");
  expect(got[1] && [isSignedWith(old, got[1]), isSignedWith(secret, got[1])]).toEqual([false, true]);
  expect((await browser.write("/webhook/secret", { password: PASSWORD })).status).toBe(200);
});

describe("telling a customer's server", () => {
  const parcel = { to: "01712345678", text: "Your parcel arrives today." };

  it("says what became of an SMS, once", async () => {
    const { software, browser } = await newSoftware();
    const { secret } = (await save(browser)).data;
    const { id } = (await software.send("/sms", parcel)).body;
    await round();
    await round();
    expect(got).toHaveLength(1);
    expect(JSON.parse(got[0]?.body ?? "")).toEqual({ event: "sms.sent", id, to: "01712345678", at: expect.any(String) });
    expect(got[0] && isSignedWith(secret, got[0])).toBe(true);

    delivered.mockResolvedValue({ state: "REFUSED", problem: "BLOCKED" });
    await software.send("/sms", parcel);
    await round();
    expect(JSON.parse(got[1]?.body ?? "").event).toBe("sms.failed");
  });

  it("tries again later with the same id, and gives up after a day", async () => {
    const { software, browser, businessId } = await newSoftware("TEST");
    await save(browser);
    answer = 503;
    await software.send("/sms", parcel);
    await round();
    await round();
    expect(got).toHaveLength(1);
    const later = () => prisma.webhookEvent.updateMany({ where: { businessId, status: "WAITING" }, data: { nextAt: new Date(Date.now() - 1000) } });
    for (let turn = 0; turn < 8; turn++) {
      await later();
      await round();
    }
    expect(got).toHaveLength(7);
    expect(new Set(got.map(({ headers }) => headers["x-event-id"])).size).toBe(1);
    expect(await prisma.webhookEvent.findMany({ where: { businessId }, select: { status: true } })).toEqual([{ status: "FAILED" }]);
  });

  describe("messages that did not arrive", () => {
    const give = (businessId: string, data: object) =>
      prisma.webhookEvent.create({ data: { businessId, body: JSON.stringify({ event: "sms.sent", id: "sms_1", to: "01712345678" }), attempts: 7, ...data } });

    it("are listed with the answer, and go out again when the customer says so", async () => {
      const { software, browser } = await newSoftware("TEST");
      await save(browser);
      answer = 500;
      await software.send("/sms", parcel);
      expect((await browser.read("/webhook/missed")).body.data).toEqual([]);
      await round();
      const { data } = (await browser.read("/webhook/missed")).body;
      expect(data).toMatchObject([{ event: "sms.sent", to: "01712345678", lastStatus: 500, nextAt: expect.any(String) }]);
      expect((await browser.read("/webhook")).body.data.missed).toBe(1);
      // We try again in a minute anyway, and it could be on its way right now
      expect((await browser.write("/webhook/missed/again", { id: data[0].id })).body.code).toBe("ALREADY_DONE");

      await prisma.webhookEvent.update({ where: { id: data[0].id }, data: { status: "FAILED" } });
      answer = 200;
      expect((await browser.write("/webhook/missed/again", { id: data[0].id })).body.data).toEqual({ count: 1 });
      await round();
      expect(new Set(got.map(({ headers }) => headers["x-event-id"])).size).toBe(1);
      expect(got).toHaveLength(2);
      expect((await browser.read("/webhook/missed")).body.data).toEqual([]);
    });

    it("all go out at once, and have all their tries again", async () => {
      const { browser, businessId } = await newCustomer();
      await save(browser);
      const tomorrow = new Date(Date.now() + 86_400_000);
      await Promise.all([give(businessId, { status: "FAILED" }), give(businessId, { nextAt: tomorrow }), give(businessId, { status: "DELIVERED" })]);
      answer = 503;
      expect((await browser.write("/webhook/missed/again", { id: null })).body.data).toEqual({ count: 2 });
      await round();
      expect(got).toHaveLength(2);
      const left = { status: "WAITING" as const, attempts: 1, lastStatus: 503 };
      expect(await prisma.webhookEvent.findMany({ where: { businessId, NOT: { status: "DELIVERED" } } })).toMatchObject([left, left]);
    });

    it("belong to one customer", async () => {
      const [one, two] = [await newCustomer(), await newCustomer()];
      await save(one.browser);
      await save(two.browser);
      const { id } = await give(one.businessId, { status: "FAILED" });
      expect((await two.browser.read("/webhook/missed")).body.data).toEqual([]);
      for (const other of [id, null]) expect((await two.browser.write("/webhook/missed/again", { id: other })).body.code).toBe("ALREADY_DONE");
      expect(await prisma.webhookEvent.findUnique({ where: { id } })).toMatchObject({ status: "FAILED" });
    });
  });

  it("does not bring the same message twice when two servers look at the same moment", async () => {
    const { software, browser } = await newSoftware("TEST");
    await save(browser);
    await Promise.all(Array.from({ length: 5 }, () => software.send("/sms", parcel)));
    await backgroundDone();
    await Promise.all([deliverDue(), deliverDue(), deliverDue()]);
    await backgroundDone();
    expect(got).toHaveLength(5);
  });

  it("does not bring it again when only our own note about it failed", async () => {
    const { browser, software, businessId } = await newSoftware();
    await save(browser);
    await software.send("/sms", { to: "01712345678", text: "Hi" });
    const note = vi.spyOn(prisma.webhook, "updateMany").mockRejectedValueOnce(new Error("The database is away"));
    await round();
    expect(note).toHaveBeenCalledOnce();
    note.mockRestore();
    expect(await prisma.webhookEvent.findFirst({ where: { businessId } })).toMatchObject({ status: "DELIVERED", attempts: 1 });
  });

  it("passes on what someone pressed behind the link in an SMS", async () => {
    const { browser, businessId } = await newCustomer();
    await save(browser);
    const linkCode = "Web" + Math.random().toString(36).slice(2, 7).padEnd(5, "a");
    await prisma.sms.create({
      data: { businessId, phone: "+8801712345678", text: "Hello", parts: 1, price: "0.40", status: "SENT", sentAt: new Date(), linkCode },
    });
    await new Browser().write(`/replies/${linkCode}`, { answer: "CONFIRMED" });
    await round();
    expect(JSON.parse(got[0]?.body ?? "")).toMatchObject({ event: "sms.reply", to: "01712345678", answer: "confirmed" });
  });

  it("still writes down that an SMS went out when the webhook is removed in the same moment", async () => {
    const { software, browser, businessId } = await newSoftware();
    await save(browser);
    const removing = prisma.$transaction(async (tx) => {
      await tx.webhook.delete({ where: { businessId } });
      await new Promise((done) => setTimeout(done, 400));
    });
    const { id } = (await software.send("/sms", parcel)).body;
    await Promise.all([removing, backgroundDone()]);
    await prisma.sms.updateMany({ where: { businessId }, data: { claimedAt: new Date(Date.now() - 11 * 60_000) } });
    await giveUpOnStuck();
    expect((await software.read(`/sms/${id}`)).body.status).toBe("sent");
    expect(await balance(browser)).toBe("99.60");
    expect(got).toHaveLength(0);
  });

  it("keeps nothing for a customer without a webhook", async () => {
    const { software, businessId } = await newSoftware("TEST");
    await software.send("/sms", parcel);
    await round();
    expect(await prisma.webhookEvent.count({ where: { businessId } })).toBe(0);
  });
});
