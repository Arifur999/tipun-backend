import { beforeEach, describe, expect, it } from "vitest";
import { newSoftware } from "../../../test/software.js";
import { balance } from "../../../test/wallet.js";
import { delivered, fillUp, newCustomer, PASSWORD, type Browser } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { Prisma } from "../../../generated/prisma/client.js";
import { unspendToday } from "./safety.spend.js";
import { SAFETY_LIMITS } from "./safety.limits.js";

const DAY = 86_400_000;
const parcel = { to: "01712345678", text: "Your order is on its way." };

const stop = (browser: Browser) => browser.write("/safety/stop");
const allow = (browser: Browser, password = PASSWORD) => browser.write("/safety/allow", { password });
const setLimit = (browser: Browser, dailyLimit: number | null, password = PASSWORD) => browser.change("/safety/limit", { dailyLimit, password });
const settings = async (browser: Browser) => (await browser.read("/safety")).body.data;

/** A campaign to three people that is ready to start and costs 1.20 */
async function campaign(browser: Browser) {
  const people = [{ phone: "01711000001" }, { phone: "01711000002" }, { phone: "01711000003" }];
  const list = await browser.write("/contacts/lists", { name: "Winter offer", people });
  const draft = await browser.write("/campaigns", { listId: list.body.data.id, text: "Your order is ready", startAt: null });
  const { id, total } = draft.body.data as { id: string; total: string };
  return { start: () => browser.write(`/campaigns/${id}/start`, { maxCost: total }) };
}

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

describe("stopping all sending", () => {
  it("shuts live keys and new campaigns at once and charges nothing", async () => {
    const { browser, software } = await newSoftware();
    const { start } = await campaign(browser);
    expect((await stop(browser)).status).toBe(200);
    expect((await settings(browser)).stoppedAt).not.toBeNull();
    const refused = await software.send("/sms", parcel);
    expect([refused.status, refused.body.error]).toEqual([403, "sending_stopped"]);
    expect((await software.read("/balance")).body.error).toBe("sending_stopped");
    expect((await software.send("/otp", { to: parcel.to })).body.error).toBe("sending_stopped");
    expect((await start()).body.code).toBe("SENDING_STOPPED");
    expect(delivered).not.toHaveBeenCalled();
    expect(await balance(browser)).toBe("100.00");
  });

  it("leaves a test key alone, because nothing goes out with it", async () => {
    const { browser, software } = await newSoftware("TEST");
    await stop(browser);
    expect((await software.send("/sms", parcel)).status).toBe(201);
  });

  it("needs the password to go on, but not to stop", async () => {
    const { browser, businessId } = await newCustomer();
    await stop(browser);
    expect((await allow(browser, "not-the-password-9")).body.code).toBe("WRONG_PASSWORD");
    expect((await settings(browser)).stoppedAt).not.toBeNull();
    await fillUp(SAFETY_LIMITS.change, businessId);
    expect((await allow(browser)).body.code).toBe("TOO_MANY_TRIES");
    expect((await stop(browser)).status).toBe(200);
  });

  it("touches only the customer who pressed it", async () => {
    const [mine, other] = [await newSoftware(), await newSoftware()];
    await stop(mine.browser);
    expect((await other.software.send("/sms", parcel)).status).toBe(201);
    expect((await settings(other.browser)).stoppedAt).toBeNull();
  });
});

describe("the limit for one day", () => {
  it("holds when many requests arrive at the same moment", async () => {
    const { browser, software } = await newSoftware();
    await setLimit(browser, 2);
    const answers = await Promise.all(Array.from({ length: 12 }, () => software.send("/sms", parcel)));
    expect(answers.filter(({ status }) => status === 201)).toHaveLength(5);
    expect(await balance(browser)).toBe("98.00");
    expect(answers.find(({ status }) => status === 402)?.body.error).toBe("spend_limit");
  });

  it("does not count an SMS that never went out, and starts again the next day", async () => {
    const { browser, software, businessId } = await newSoftware();
    await setLimit(browser, 2);
    delivered.mockResolvedValue({ state: "REFUSED", problem: "NO" });
    await software.send("/sms", parcel);
    await backgroundDone();
    expect((await settings(browser)).spentToday).toBe("0.00");

    await prisma.business.update({ where: { id: businessId }, data: { spentToday: 2, spentOn: new Date(Date.now() - 2 * DAY) } });
    expect((await settings(browser)).spentToday).toBe("0.00");
    expect((await software.send("/sms", parcel)).status).toBe(201);
  });

  it("does not let money from an earlier day make room today", async () => {
    const { browser, software, businessId } = await newSoftware();
    await software.send("/sms", parcel);
    await prisma.$transaction((tx) => unspendToday(tx, businessId, new Prisma.Decimal("0.40"), new Date(Date.now() - 2 * DAY)));
    expect(await settings(browser)).toMatchObject({ spentToday: "0.40" });
  });

  it("changes only with the password, and can be taken away again", async () => {
    const { browser } = await newCustomer();
    expect((await setLimit(browser, 500, "not-the-password-9")).body.code).toBe("WRONG_PASSWORD");
    expect((await settings(browser)).dailyLimit).toBeNull();
    for (const odd of [0, -5, 1.5]) expect((await setLimit(browser, odd)).body.code).toBe("VALIDATION_FAILED");
    await setLimit(browser, 500);
    await setLimit(browser, null);
    expect((await settings(browser)).dailyLimit).toBeNull();
  });
});

describe("what happened in an account", () => {
  const activity = async (browser: Browser) => (await browser.read("/safety/activity")).body.data as { action: string; by: string; ip: string | null }[];

  it("shows the newest first, with where it came from, and only one's own", async () => {
    const [{ browser }, other] = [await newCustomer(), await newCustomer()];
    await stop(browser);
    await allow(browser);
    await stop(other.browser);
    expect(await activity(browser)).toMatchObject([
      { action: "sending.allowed", by: "YOU", ip: browser.ip },
      { action: "sending.stopped", by: "YOU", ip: browser.ip },
    ]);
  });

  it("does not tell from which address one of us worked, nor that we looked at anything", async () => {
    const { browser, businessId } = await newCustomer();
    const admin = await newCustomer();
    await prisma.user.update({ where: { id: admin.userId }, data: { role: "SUPER_ADMIN" } });
    const about = { businessId, userId: admin.userId, ipAddress: "10.1.2.3", userAgent: "Office" };
    await prisma.activityLog.createMany({
      data: ["kyc.opened", "kyc.nid_seen", "messages.read", "watch.fine", "campaign.released", "link.forgotten", "kyc.approved"].map((action) => ({
        ...about,
        action,
      })),
    });
    expect(await activity(browser)).toMatchObject([{ action: "kyc.approved", by: "TIPUN", ip: null, userAgent: null }]);
  });
});
