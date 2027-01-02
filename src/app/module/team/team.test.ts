import { describe, expect, it } from "vitest";
import { giveMoney } from "../../../test/wallet.js";
import {
  Browser,
  countSms,
  lastSms,
  logIn,
  mailSent,
  newAdmin,
  newCustomer,
  newForm,
  newStaff,
  PASSWORD,
  saved,
  signUp,
  smsSent,
} from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { removeExpired } from "../../lib/cleanup.js";
import { prisma } from "../../lib/prisma.js";

interface Member {
  id: string;
  name: string;
  phone: string;
  maySend: boolean;
}

const newPhone = () => newForm().phone;
const invite = (browser: Browser, form: object = {}) =>
  browser.write("/team/invites", { name: "Rakib Hasan", phone: newPhone(), maySend: false, password: PASSWORD, ...form });
const teamOf = async (browser: Browser) => (await browser.read("/team")).body.data as { members: Member[]; invites: Member[]; max: number };
const tokenIn = (phone: string) => new URL(/http\S+/.exec(lastSms(saved(phone)))?.[0] ?? "http://none").hash.replace("#token=", "");
const join = (token: string, form: object = {}, browser = new Browser()) =>
  browser.post("/invite/join", { token, email: newForm().email, password: PASSWORD, acceptedTerms: true, language: "en", ...form });

/** Someone who was invited and joined */
async function joined(owner: Browser, form: object = {}) {
  const phone = newPhone();
  expect((await invite(owner, { phone, ...form })).status).toBe(201);
  const browser = new Browser();
  expect((await join(tokenIn(phone), {}, browser)).status).toBe(200);
  return { browser, phone };
}

describe("inviting someone", () => {
  it("gives them a login of their own through the link in the SMS", async () => {
    const { browser: owner, businessId, phone: ownersPhone } = await newCustomer();
    const [phone, email] = [newPhone(), newForm().email];
    expect((await invite(owner, { phone, password: "not-the-password-9" })).body.code).toBe("WRONG_PASSWORD");
    expect((await invite(owner, { phone, maySend: true })).status).toBe(201);
    expect(await teamOf(owner)).toMatchObject({ members: [], invites: [{ name: "Rakib Hasan", phone: saved(phone), maySend: true }], max: 10 });
    // A name could be a message of its own, so nothing the owner typed is in there
    expect(lastSms(saved(phone))).not.toMatch(/Rakib|Nusrat/);

    const token = tokenIn(phone);
    const visitor = new Browser();
    const seen = await visitor.post("/invite", { token });
    expect(seen.body.data).toEqual({ business: "Nusrat Fashion", name: "Rakib Hasan", phone: expect.stringContaining("•") });
    expect((await join(token, { password: "password-1234" })).body.code).toBe("WEAK_PASSWORD");
    expect((await join(token, { email }, visitor)).status).toBe(200);
    expect((await visitor.get("/me")).body.data).toMatchObject({
      name: "Rakib Hasan",
      phone: saved(phone),
      emailVerified: false,
      business: { id: businessId, role: "STAFF", maySend: true },
    });
    expect((await teamOf(owner)).members).toMatchObject([{ name: "Rakib Hasan", phone: saved(phone), maySend: true }]);
    expect((await teamOf(owner)).invites).toEqual([]);
    // Once only
    expect((await join(token)).body.code).toBe("LINK_EXPIRED");
    await backgroundDone();
    expect(mailSent.mock.calls.some(([message]) => message.to === email)).toBe(true);
    expect(lastSms(ownersPhone)).toMatch(/Tipun/);
    // And they log in like everyone else, with a code to their own phone
    expect((await logIn(phone)).response.status).toBe(200);
  });

  it("says the same to the owner when the number has an account, and sends no link", async () => {
    const { browser: owner } = await newCustomer();
    const { form } = await signUp();
    const before = countSms(saved(form.phone));
    const known = await invite(owner, { phone: form.phone });
    const unknown = await invite(owner);
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
    expect(countSms(saved(form.phone))).toBe(before + 1);
    expect(lastSms(saved(form.phone))).not.toContain("http");
    const invites = (await teamOf(owner)).invites as object[];
    expect(Object.keys(invites[0] ?? {})).toEqual(Object.keys(invites[1] ?? {}));
  });

  it("needs a checked NID, and has an end", async () => {
    const starter = await newCustomer("OWN_BUSINESS", "STARTER");
    expect((await invite(starter.browser)).body.code).toBe("KYC_NEEDED");
    const { browser, businessId } = await newCustomer();
    for (let count = 0; count < 9; count += 1) await newStaff(businessId);
    const both = await Promise.all([invite(browser), invite(browser)]);
    expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await invite(browser)).body.code).toBe("TEAM_FULL");
    const [open] = (await teamOf(browser)).invites;
    expect((await browser.remove(`/team/invites/${open?.id}`)).status).toBe(200);
    expect((await invite(browser)).status).toBe(201);
    await prisma.teamInvite.deleteMany({ where: { businessId } });
    for (let count = 0; count < 6; count += 1) {
      await invite(browser);
      await prisma.teamInvite.deleteMany({ where: { businessId } });
    }
    expect((await invite(browser)).body.code).toBe("TOO_MANY_TRIES");
  });

  it("ends the old link when the same number is invited again, or the invite is taken back", async () => {
    const { browser } = await newCustomer();
    const phone = newPhone();
    await invite(browser, { phone });
    const first = tokenIn(phone);
    await invite(browser, { phone, name: "Rakib" });
    const second = tokenIn(phone);
    expect((await join(first)).body.code).toBe("LINK_EXPIRED");
    const { invites } = await teamOf(browser);
    expect(invites).toMatchObject([{ name: "Rakib" }]);
    const other = await newCustomer();
    expect((await other.browser.remove(`/team/invites/${invites[0]?.id}`)).body.code).toBe("NOT_FOUND");
    expect((await browser.remove(`/team/invites/${invites[0]?.id}`)).status).toBe(200);
    expect((await join(second)).body.code).toBe("LINK_EXPIRED");
  });

  it("runs out after two days and is deleted then", async () => {
    const { browser, businessId } = await newCustomer();
    const phone = newPhone();
    await invite(browser, { phone });
    await prisma.teamInvite.updateMany({ where: { businessId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await new Browser().post("/invite", { token: tokenIn(phone) })).body.code).toBe("LINK_EXPIRED");
    expect((await join(tokenIn(phone))).body.code).toBe("LINK_EXPIRED");
    expect((await teamOf(browser)).invites).toEqual([]);
    await removeExpired();
    expect(await prisma.teamInvite.count({ where: { businessId } })).toBe(0);
  });

  it("leaves no invite behind when the SMS could not be sent", async () => {
    const { browser, businessId } = await newCustomer();
    smsSent.mockRejectedValueOnce(new Error("no connection"));
    expect((await invite(browser)).body.code).toBe("SMS_NOT_SENT");
    expect(await prisma.teamInvite.count({ where: { businessId } })).toBe(0);
  });

  it("lets one person join once, also when the button is pressed twice", async () => {
    const { browser, businessId } = await newCustomer();
    const phone = newPhone();
    await invite(browser, { phone });
    const both = await Promise.all([join(tokenIn(phone)), join(tokenIn(phone))]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 400]);
    expect(await prisma.businessMember.count({ where: { businessId } })).toBe(2);
    expect((await invite(browser, { phone })).body.code).toBe("ALREADY_EXISTS");
  });
});

describe("the team", () => {
  it("may send only while the owner says so", async () => {
    const { browser: owner, businessId } = await newCustomer();
    await giveMoney(businessId, "100");
    const { browser } = await joined(owner);
    const people = [{ name: "Karim", phone: newPhone() }];
    const { id: listId } = (await browser.write("/contacts/lists", { name: "Eid", people })).body.data;
    const draft = { listId, text: "Eid Mubarak", startAt: null };
    const { id, total, savedAt } = (await browser.write("/campaigns", draft)).body.data;
    expect((await browser.write(`/campaigns/${id}/start`, { maxCost: total })).body.code).toBe("MAY_NOT_SEND");

    const [member] = (await teamOf(owner)).members;
    const path = `/team/members/${member?.id}`;
    expect((await owner.write(`${path}/allow`, { password: "not-the-password-9" })).body.code).toBe("WRONG_PASSWORD");
    expect((await owner.write(`${path}/allow`, { password: PASSWORD })).status).toBe(200);
    // Someone else changed the text after the cost was shown
    await owner.change(`/campaigns/${id}`, { ...draft, text: "Eid Mubarok" });
    expect((await browser.write(`/campaigns/${id}/start`, { maxCost: total, savedAt })).body.code).toBe("PRICE_CHANGED");
    const again = (await browser.change(`/campaigns/${id}`, draft)).body.data;
    expect((await browser.write(`/campaigns/${id}/start`, { maxCost: total, savedAt: again.savedAt })).status).toBe(200);

    expect((await owner.write(`${path}/stop`)).status).toBe(200);
    expect((await browser.write(`/campaigns/${id}/move`, { to: "PAUSED" })).status).toBe(200);
    expect((await browser.write(`/campaigns/${id}/move`, { to: "ACTIVE" })).body.code).toBe("MAY_NOT_SEND");
    const other = await newCustomer();
    expect((await other.browser.write(`${path}/allow`, { password: PASSWORD })).body.code).toBe("NOT_FOUND");
    expect((await other.browser.write(`${path}/stop`)).body.code).toBe("NOT_FOUND");
    expect((await other.browser.remove(path)).body.code).toBe("NOT_FOUND");
  });

  it("shuts someone out at once who is removed, and frees the number", async () => {
    const { browser: owner } = await newCustomer();
    const { browser, phone } = await joined(owner);
    const [member] = (await teamOf(owner)).members;
    expect((await owner.remove(`/team/members/${member?.id}`)).status).toBe(200);
    expect((await browser.get("/me")).status).toBe(401);
    expect((await new Browser().post("/login", { identifier: phone, password: PASSWORD })).body.code).toBe("WRONG_LOGIN");
    expect((await teamOf(owner)).members).toEqual([]);
    expect((await owner.remove(`/team/members/${member?.id}`)).body.code).toBe("NOT_FOUND");
    await signUp({ ...newForm(), phone });
  });

  it("can never remove the owner or give them less", async () => {
    const { browser, businessId } = await newCustomer();
    const { id } = await prisma.businessMember.findFirstOrThrow({ where: { businessId } });
    expect((await browser.remove(`/team/members/${id}`)).body.code).toBe("NOT_FOUND");
    expect((await browser.write(`/team/members/${id}/stop`)).body.code).toBe("NOT_FOUND");
  });

  it("goes out and comes back with the account, and nobody joins while it is suspended", async () => {
    const [{ browser: admin }, { browser: owner, businessId }] = [await newAdmin(), await newCustomer()];
    const { browser, phone } = await joined(owner);
    const late = newPhone();
    await invite(owner, { phone: late });
    await admin.write(`/admin/customers/${businessId}/suspend`, { reason: "They send scams" });
    expect((await browser.get("/me")).status).toBe(401);
    expect((await new Browser().post("/login", { identifier: phone, password: PASSWORD })).body.code).toBe("ACCOUNT_SUSPENDED");
    expect((await join(tokenIn(late))).body.code).toBe("LINK_EXPIRED");
    await admin.write(`/admin/customers/${businessId}/allow`, { password: PASSWORD });
    expect((await logIn(phone)).response.status).toBe(200);
    expect((await admin.read(`/admin/customers/${businessId}`)).body.data.team).toMatchObject([{ phone: saved(phone), maySend: false }]);
  });

  it("shows the owner what everyone did, and everyone else only their own", async () => {
    const { browser: owner } = await newCustomer();
    const { browser } = await joined(owner);
    await browser.write("/safety/stop");
    const mine = (await owner.read("/safety/activity")).body.data as { action: string; by: string; name: string | null }[];
    expect(mine).toContainEqual(expect.objectContaining({ action: "sending.stopped", by: "TEAM", name: "Rakib Hasan" }));
    expect(mine).toContainEqual(expect.objectContaining({ action: "team.invited", by: "YOU", name: null }));
    const theirs = (await browser.read("/safety/activity")).body.data as { action: string; by: string }[];
    expect(theirs.map(({ action, by }) => `${by} ${action}`)).toEqual(["YOU sending.stopped", "YOU team.joined"]);
  });
});
