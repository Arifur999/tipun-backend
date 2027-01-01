import { beforeEach, describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { newSoftware } from "../../../test/software.js";
import { newVoice } from "../../../test/voice.js";
import { balance, giveMoney } from "../../../test/wallet.js";
import { countSms, delivered, lastSms, newAdmin, newCustomer, PASSWORD, type Browser } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import type { SentTextView, WarningView, WatchedView } from "./watch.interface.js";

const THREAT = "টাকা না দিলে তোকে মেরে ফেলব";
const KIND = "আপনার অর্ডার রেডি";

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

const find = async (admin: Browser, businessId: string, tab = "open") =>
  (await everyPage<WatchedView>(admin, `/admin/watch?tab=${tab}`)).find(({ business }) => business.id === businessId);
const warningOf = async (browser: Browser) => (await browser.read("/safety/warning")).body.data as WarningView;

/** A customer with money and a list of one person, and a way to start a campaign to them */
async function shop() {
  const customer = await newCustomer();
  await giveMoney(customer.businessId, "10");
  const list = await customer.browser.write("/contacts/lists", { name: "Everyone", people: [{ name: "Rahima", phone: "01711000001" }] });
  const draft = async (text: string) => {
    const { id, total } = (await customer.browser.write("/campaigns", { listId: list.body.data.id, text, startAt: null })).body.data;
    return { id, total } as { id: string; total: string };
  };
  const start = async (text: string) => {
    const { id, total } = await draft(text);
    return customer.browser.write(`/campaigns/${id}/start`, { maxCost: total });
  };
  return { ...customer, draft, start };
}

/** What the newest try looks like for the website of an admin */
const seen = (watched: WatchedView | undefined, password = PASSWORD) => ({ seenAt: watched?.seenAt, password });

describe("a text that threatens someone", () => {
  it("does not go out in a campaign, costs nothing, and the owner gets a warning that says nothing about us looking", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    const { id } = await mine.draft(THREAT);
    const [test, start] = [await mine.browser.write(`/campaigns/${id}/test`), await mine.start(THREAT)];
    await backgroundDone();

    for (const { status, body } of [test, start]) expect([status, body.code]).toEqual([422, "TEXT_HARMFUL"]);
    expect(delivered).not.toHaveBeenCalled();
    expect(await balance(mine.browser)).toBe("10.00");
    expect(lastSms(mine.phone)).toContain("ব্যান হতে পারে");
    expect(countSms(mine.phone)).toBe(1);
    const warning = await warningOf(mine.browser);
    expect(warning).toMatchObject({ held: false, warning: { kind: "CAMPAIGN", text: THREAT, reason: null } });
    expect(JSON.stringify([test.body, start.body, warning]) + lastSms(mine.phone)).not.toMatch(/review|admin|look|দেখছি|যাচাই/i);

    // Who, what, how often and when
    expect(await find(admin, mine.businessId)).toMatchObject({
      owner: { phone: expect.stringContaining(mine.phone) },
      ...{ times: 2, before: 0, heldAt: null },
      flags: [{ kind: "CAMPAIGN", rule: "HARM", text: THREAT, times: 2, who: expect.any(String) }],
    });
    const { body } = await admin.read("/admin/today");
    expect(body.data.waiting.watched).toBeGreaterThan(0);
  });

  it("is refused for the software of a customer too, with the name of the key in our list", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await newSoftware()];
    const answers = [
      await mine.software.send("/sms", { to: "01711000001", text: "I will kill you" }),
      await mine.software.send("/otp", { to: "01711000001", brand: "I will kill you" }),
      await mine.software.send("/sms", { to: "01711000001", text: "Offer: bit.ly/abc" }),
    ];
    expect(answers.map(({ status, body }) => [status, body.error])).toEqual([
      [422, "text_harmful"],
      [422, "text_harmful"],
      [422, "text_not_allowed"],
    ]);
    const watched = await find(admin, mine.businessId);
    expect(watched?.flags.map(({ rule, times, who }) => [rule, times, who])).toEqual([
      ["HARM", 2, "Shop website"],
      ["SCAM", 1, "Shop website"],
    ]);
  });

  it("is refused for a test key as well, without a warning", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await newSoftware("TEST")];
    const { status } = await mine.software.send("/sms", { to: "01711000001", text: "I will kill you" });
    await backgroundDone();
    expect(status).toBe(422);
    expect(await find(admin, mine.businessId)).toBeUndefined();
    expect(countSms(mine.phone)).toBe(0);
  });

  it("turns off sending after three different ones, until one of us decides", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await newSoftware()];
    const sms = (text: string) => mine.software.send("/sms", { to: "01711000001", text });
    for (const text of ["I will kill you", "We will kidnap her", "I will murder you"]) expect((await sms(text)).status).toBe(422);
    const blocked = await sms(KIND);
    await backgroundDone();
    expect([blocked.status, blocked.body.error]).toEqual([403, "sending_held"]);
    expect(lastSms(mine.phone)).toContain("পাঠানো বন্ধ");
    expect(countSms(mine.phone)).toBe(2);
    expect(await warningOf(mine.browser)).toMatchObject({ held: true });

    const watched = await find(admin, mine.businessId);
    expect(watched?.heldAt).toBeTruthy();
    expect((await admin.write(`/admin/watch/${mine.businessId}/warn`, { ...seen(watched), reason: "No threats." })).status).toBe(200);
    await backgroundDone();
    expect(lastSms(mine.phone)).toContain("No threats.");
    expect((await sms(KIND)).status).toBe(201);
    expect(await warningOf(mine.browser)).toMatchObject({ held: false, warning: { reason: "No threats." } });
    expect(await find(admin, mine.businessId, "done")).toMatchObject({ before: 1, flags: [{ ending: "WARNED" }, { ending: "WARNED" }, { ending: "WARNED" }] });
  });

  it("counts one text that is tried again and again", async () => {
    const mine = await newSoftware();
    const answers = await Promise.all(Array.from({ length: 10 }, () => mine.software.send("/sms", { to: "01711000001", text: "I will kill you" })));
    expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([422]));
    expect(await prisma.flag.findMany({ where: { businessId: mine.businessId }, select: { times: true } })).toEqual([{ times: 10 }]);
    expect(await warningOf(mine.browser)).toMatchObject({ held: true });
  });

  it("is seen behind many scams, because each rule has its own room", async () => {
    const mine = await newSoftware();
    await prisma.flag.createMany({
      data: Array.from({ length: 50 }, (_, i) => ({ businessId: mine.businessId, kind: "API" as const, rule: "SCAM" as const, text: `${i}` })),
    });
    expect((await mine.software.send("/sms", { to: "01711000001", text: "I will kill you" })).status).toBe(422);
    expect((await mine.software.send("/sms", { to: "01711000001", text: "You won a prize, send your PIN" })).status).toBe(422);
    expect(await prisma.flag.groupBy({ by: ["rule"], where: { businessId: mine.businessId }, _count: true, orderBy: { rule: "asc" } })).toEqual([
      { rule: "HARM", _count: 1 },
      { rule: "SCAM", _count: 50 },
    ]);
  });

  it("keeps campaigns that already run from going on", async () => {
    const mine = await shop();
    expect((await mine.start(KIND)).status).toBe(200);
    for (const text of ["I will kill you", "We will kidnap her", "I will murder you"]) await mine.start(text);
    const { status, body } = await mine.start("Another one");
    expect([status, body.code]).toEqual([403, "SENDING_HELD"]);
  });
});

describe("what a Super Admin can do about it", () => {
  it("says it was nothing, and the customer has no warning any more", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    await mine.start(THREAT);
    const url = `/admin/watch/${mine.businessId}/fine`;
    const watched = await find(admin, mine.businessId);
    expect((await admin.write(url, seen(watched, "not-the-password-9"))).body.code).toBe("WRONG_PASSWORD");
    const form = seen(watched);
    expect((await admin.write(url, form)).status).toBe(200);
    expect((await admin.write(url, form)).body.code).toBe("ALREADY_DONE");
    expect(await warningOf(mine.browser)).toEqual({ held: false, warning: null });
    const { body } = await mine.browser.read("/safety/activity");
    expect(JSON.stringify(body)).not.toContain("watch.fine");
  });

  it("sees everything a decision counts for, with the threats first", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    await mine.start(THREAT);
    const lastAt = (minutes: number) => new Date(Date.now() + minutes * 60_000);
    await prisma.flag.createMany({
      data: Array.from({ length: 7 }, (_, i) => ({
        ...{ businessId: mine.businessId, kind: "API" as const, rule: "SCAM" as const, text: `${i}`, lastAt: lastAt(i) },
      })),
    });
    const watched = await find(admin, mine.businessId);
    expect(watched?.flags.map(({ text }) => text)).toEqual([THREAT, "6", "5", "4", "3", "2", "1", "0"]);
    expect((await admin.write(`/admin/watch/${mine.businessId}/fine`, seen(watched))).status).toBe(200);
    expect(await find(admin, mine.businessId)).toBeUndefined();
  });

  it("does not close a try that came in after the page was opened", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    await mine.start(THREAT);
    const form = seen(await find(admin, mine.businessId));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await mine.start("I will kill you");
    await admin.write(`/admin/watch/${mine.businessId}/fine`, form);
    expect((await find(admin, mine.businessId))?.flags.map(({ text }) => text)).toEqual(["I will kill you"]);
  });

  it("shuts the customer out, and that closes it", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    await mine.start(THREAT);
    expect((await admin.write(`/admin/customers/${mine.businessId}/suspend`, { reason: "Threats" })).status).toBe(200);
    expect(await find(admin, mine.businessId)).toBeUndefined();
    expect(await find(admin, mine.businessId, "done")).toMatchObject({ suspendedAt: expect.any(String), flags: [{ ending: "SUSPENDED", reason: "Threats" }] });
  });

  it("marks a recording as harmful, which is a warning too", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await newCustomer()];
    const { id } = await newVoice(mine.businessId, { name: "Late payers", status: "WAITING" });
    await admin.write(`/admin/voices/${id}/refuse`, { reason: "It threatens people.", harmful: true });
    await backgroundDone();
    expect(lastSms(mine.phone)).toMatch(/It threatens people\..*ব্যান হতে পারে/);
    expect(await find(admin, mine.businessId)).toMatchObject({ flags: [{ kind: "VOICE", rule: "MARKED", text: "Late payers" }] });
    expect(await warningOf(mine.browser)).toMatchObject({ warning: { kind: "VOICE", text: "Late payers", reason: "It threatens people." } });
  });

  it("marks a campaign that waits as harmful", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    const { id, total } = await mine.draft("Pay at www.evil-shop.xyz");
    await mine.browser.write(`/campaigns/${id}/start`, { maxCost: total });
    expect((await admin.write(`/admin/campaigns/${id}/refuse`, { reason: "This is a scam.", harmful: true })).status).toBe(200);
    expect(await find(admin, mine.businessId)).toMatchObject({ flags: [{ kind: "CAMPAIGN", rule: "MARKED", text: "Pay at www.evil-shop.xyz" }] });
    expect(await balance(mine.browser)).toBe("10.00");
  });

  it("reads what a customer sent, without numbers, and every look is written down once", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await newSoftware()];
    await mine.software.send("/sms", { to: "01711000001", text: KIND });
    await mine.software.send("/sms", { to: "01711000002", text: KIND });
    await mine.software.send("/otp", { to: "01711000003", language: "en" });
    const url = `/admin/customers/${mine.businessId}/messages`;
    const texts = (await admin.read(url)).body.data as SentTextView[];
    await admin.read(url);
    expect(texts).toHaveLength(2);
    expect(texts[1]).toMatchObject({ text: KIND, campaign: null, count: 2 });
    expect(texts[0]?.text).toContain("••••••");
    expect(JSON.stringify(texts)).not.toContain("0171100000");
    expect(await prisma.activityLog.count({ where: { businessId: mine.businessId, action: "messages.read" } })).toBe(1);
    expect(JSON.stringify((await mine.browser.read("/safety/activity")).body)).not.toContain("messages.read");
  });

  it("is not for customers", async () => {
    const mine = await newCustomer();
    for (const path of ["/admin/watch", `/admin/customers/${mine.businessId}/messages`]) expect((await mine.browser.read(path)).status).toBe(403);
  });
});

it("refuses a prize for a PIN in a campaign at once", async () => {
  const mine = await shop();
  const { status, body } = await mine.start("You won a lottery! Send us your bKash PIN");
  expect([status, body.code]).toEqual([422, "TEXT_NOT_ALLOWED"]);
  expect(await warningOf(mine.browser)).toMatchObject({ warning: { text: "You won a lottery! Send us your bKash PIN" } });
});
