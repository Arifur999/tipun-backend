import { beforeEach, describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { newVoice } from "../../../test/voice.js";
import { balance, giveMoney } from "../../../test/wallet.js";
import { delivered, lastSms, newAdmin, newCustomer, type Browser } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import type { CampaignDetail, ReviewView } from "../campaign/campaign.interface.js";

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

/** A customer with money and a list of two people */
async function shop(money = "10") {
  const customer = await newCustomer();
  await giveMoney(customer.businessId, money);
  const people = [{ name: "Rahima", phone: "01711000001" }, { phone: "01711000002" }];
  const list = await customer.browser.write("/contacts/lists", { name: "Winter offer", people });
  return { ...customer, listId: list.body.data.id as string };
}

/** Writes a campaign and presses start. */
async function send({ browser, listId }: { browser: Browser; listId: string }, text: string) {
  const { id, total } = (await browser.write("/campaigns", { listId, text, startAt: null })).body.data as { id: string; total: string };
  expect((await browser.write(`/campaigns/${id}/start`, { maxCost: total })).status).toBe(200);
  return id;
}

const report = async (browser: Browser, id: string) => (await browser.read(`/campaigns/${id}`)).body.data as CampaignDetail;
const stateOf = async (browser: Browser, id: string) => (await report(browser, id)).state;

const inReview = async (admin: Browser, id: string) => (await everyPage<ReviewView>(admin, "/admin/campaigns")).find((campaign) => campaign.id === id);

describe("a campaign that looks like spam", () => {
  it("shows us the SMS that met a rule, however far down in the list", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    const people = Array.from({ length: 9 }, (_, n) => ({ name: `Person ${n}`, phone: `0181200000${n}` }));
    people[7] = { name: "lottery at evil-login.xyz", phone: "01812000007" };
    people[8] = { name: "other.xyz", phone: "01812000008" };
    const list = await mine.browser.write("/contacts/lists", { name: "Names", people });
    const id = await send({ ...mine, listId: list.body.data.id }, "Hello {name}");
    expect(await inReview(admin, id)).toMatchObject({ doubts: ["PRIZE", "LINK"], examples: ["Hello lottery at evil-login.xyz", "Hello other.xyz"] });
  });

  it("tells us that it also calls people, and what they hear", async () => {
    const [{ browser: admin }, { browser, businessId, listId }] = [await newAdmin(), await shop()];
    const { id: voiceId } = await newVoice(businessId);
    const draft = { listId, text: "See www.nusrat-fashion.com", startAt: null, call: { voiceId, after: 2 } };
    const { id, total } = (await browser.write("/campaigns", draft)).body.data as { id: string; total: string };
    await browser.write(`/campaigns/${id}/start`, { maxCost: total });
    expect(await inReview(admin, id)).toMatchObject({ call: { name: "Order confirm", after: 2 } });
  });

  it("waits for us, and goes out once it is released", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    const id = await send(mine, "Dear {name}, see www.nusrat-fashion.com");
    expect(await stateOf(mine.browser, id)).toBe("REVIEW");
    expect(await balance(mine.browser)).toBe("9.20");
    expect(await inReview(admin, id)).toMatchObject({
      business: { id: mine.businessId },
      examples: ["Dear Rahima, see www.nusrat-fashion.com", "Dear, see www.nusrat-fashion.com"],
      people: 2,
      held: "0.80",
      doubts: ["LINK"],
      call: null,
    });
    // Nobody but us can let it go out
    await mine.browser.write(`/campaigns/${id}/resume`);
    expect(await stateOf(mine.browser, id)).toBe("REVIEW");

    const answers = await Promise.all([id, id.toUpperCase()].map((same) => admin.write(`/admin/campaigns/${same}/release`)));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["ALREADY_DONE", undefined]);
    expect(await stateOf(mine.browser, id)).toBe("LIVE");
    expect(await inReview(admin, id)).toBeUndefined();
    // We know this website now, but a lottery is still a lottery
    expect(await stateOf(mine.browser, await send(mine, "New at nusrat-fashion.com/sale"))).toBe("LIVE");
    expect(await stateOf(mine.browser, await send(mine, "You won a prize, see nusrat-fashion.com"))).toBe("REVIEW");
    // Only for this customer
    const other = await shop();
    expect(await stateOf(other.browser, await send(other, "See nusrat-fashion.com"))).toBe("REVIEW");
  });

  it("stays paused when its day is over before we let it go, and the customer hears that", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    const id = await send(mine, "Only today: www.nusrat-fashion.com");
    await prisma.campaign.update({ where: { id }, data: { startAt: new Date(Date.now() - 25 * 3_600_000) } });
    expect((await admin.write(`/admin/campaigns/${id}/release`)).status).toBe(200);
    expect(await stateOf(mine.browser, id)).toBe("PAUSED");
    await backgroundDone();
    expect(lastSms(mine.phone)).toBe(smsText.campaignLate("bn"));
    expect(delivered).not.toHaveBeenCalled();
  });

  it("asks again about a link that a Super Admin took back", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    await admin.write(`/admin/campaigns/${await send(mine, "See www.nusrat-fashion.com")}/release`);
    const knownLinks = async () => (await admin.read(`/admin/customers/${mine.businessId}`)).body.data.knownLinks;
    expect(await knownLinks()).toEqual(["nusrat-fashion.com"]);
    const forget = async () => (await admin.write(`/admin/customers/${mine.businessId}/links/forget`, { link: "nusrat-fashion.com" })).body.code;
    expect(await forget()).toBeUndefined();
    expect(await forget()).toBe("ALREADY_DONE");
    expect(await knownLinks()).toEqual([]);

    const sites = ["one.example.com", "two.example.com", "three.example.com"];
    const ids: string[] = [];
    for (const site of sites) ids.push(await send(mine, `See ${site}`));
    await Promise.all(ids.map((id) => admin.write(`/admin/campaigns/${id}/release`)));
    expect((await knownLinks()).sort()).toEqual([...sites].sort());
    expect(await stateOf(mine.browser, await send(mine, "See www.nusrat-fashion.com"))).toBe("REVIEW");
  });

  it("gives the money back when we refuse it, and the customer reads why", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    const id = await send(mine, "আপনি লটারি জিতেছেন");
    expect((await admin.write(`/admin/campaigns/${id}/refuse`, { reason: "We do not send lottery offers" })).status).toBe(200);
    expect((await admin.write(`/admin/campaigns/${id}/release`)).body.code).toBe("ALREADY_DONE");
    expect(await report(mine.browser, id)).toMatchObject({ state: "CANCELLED", refusedFor: "We do not send lottery offers", spent: "0.00" });
    expect(await balance(mine.browser)).toBe("10.00");
    await backgroundDone();
    expect(lastSms(mine.phone)).toContain("We do not send lottery offers");
    expect(delivered).not.toHaveBeenCalled();
  });

  it("can be cancelled by the customer while it waits", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await shop()];
    const id = await send(mine, "Your PIN is needed");
    expect((await mine.browser.write(`/campaigns/${id}/cancel`)).status).toBe(200);
    expect(await balance(mine.browser)).toBe("10.00");
    expect((await admin.write(`/admin/campaigns/${id}/release`)).body.code).toBe("ALREADY_DONE");
  });

  it("is also held for a link that hides in a name", async () => {
    const mine = await shop();
    await mine.browser.write(`/contacts/lists/${mine.listId}/people`, { name: "bit.ly/x1", phone: "01711000003" });
    expect(await stateOf(mine.browser, await send(mine, "Dear {name}, your order is ready"))).toBe("REVIEW");
  });

  it("is held when it goes to far more people than usual, also in small pieces", async () => {
    const mine = await shop();
    const first = await send(mine, "Your order is ready");
    expect(await stateOf(mine.browser, first)).toBe("LIVE");
    await prisma.campaign.update({ where: { id: first }, data: { people: 1000 } });
    expect(await stateOf(mine.browser, await send(mine, "Your order is ready"))).toBe("REVIEW");
    // Someone who has written to that many before may do it again
    await prisma.campaign.update({ where: { id: first }, data: { status: "FINISHED", settledAt: new Date() } });
    expect(await stateOf(mine.browser, await send(mine, "Your order is ready"))).toBe("LIVE");
  });

  it("is held too when many small ones start at the same moment", async () => {
    const mine = await shop("1000");
    const people = Array.from({ length: 598 }, (_, n) => ({ listId: mine.listId, phone: `+88018120${String(n).padStart(5, "0")}` }));
    await prisma.contact.createMany({ data: people });
    const drafts = await Promise.all(["A", "B", "C"].map((text) => mine.browser.write("/campaigns", { listId: mine.listId, text, startAt: null })));
    const prices = drafts.map(({ body }) => body.data as { id: string; total: string });
    await Promise.all(prices.map(({ id, total }) => mine.browser.write(`/campaigns/${id}/start`, { maxCost: total })));
    const states = await Promise.all(prices.map(({ id }) => stateOf(mine.browser, id)));
    expect(states.sort()).toEqual(["LIVE", "REVIEW", "REVIEW"]);
  });

  it("is held as well when the big one was cancelled after most of it went out", async () => {
    const mine = await shop();
    const first = await send(mine, "Your order is ready");
    await mine.browser.write(`/campaigns/${first}/cancel`);
    const { businessId } = mine;
    const went = { businessId, campaignId: first, text: "Hi", parts: 1, price: "0.40", status: "SENT", claimedAt: new Date() } as const;
    await prisma.sms.createMany({ data: Array.from({ length: 1000 }, (_, n) => ({ ...went, phone: `+88018110${String(n).padStart(5, "0")}` })) });
    expect(await stateOf(mine.browser, await send(mine, "Your order is ready"))).toBe("REVIEW");
  });
});
