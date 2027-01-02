import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { newSoftware } from "../../../test/software.js";
import { Browser, lastCode, lastSms, lastToken, newAdmin, newCustomer, newForm, PASSWORD, saved, signUp } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import type { CustomerDetail, CustomerView } from "./admin.interface.js";

const WRONG = "not-the-password-9";
const parcel = { to: "01712345678", text: "Your order is on its way." };
const reason = "Too many complaints";

const find = async (admin: Browser, query: string) => (await admin.read(`/admin/customers?${query}`)).body.data as CustomerView[];
const detail = async (admin: Browser, id: string) => (await admin.read(`/admin/customers/${id}`)).body.data as CustomerDetail;

describe("customers", () => {
  it("are found by a part of the number or the name, and shown with what they spent", async () => {
    const [{ browser: admin }, { software, businessId, phone }] = [await newAdmin(), await newSoftware()];
    await software.send("/sms", parcel);
    const [found] = await find(admin, `find=${phone.slice(-8)}`);
    expect(found).toMatchObject({ id: businessId, kind: "SOFTWARE_COMPANY", balance: "99.60", spentThisMonth: "0.40", smsPrice: "0.40", suspendedAt: null });
    expect(await find(admin, `find=${phone.slice(-8)}&tab=shops`)).toEqual([]);
    expect(await find(admin, "find=nobody%20has%20this%20name")).toEqual([]);
    expect(await find(admin, `find=${phone.slice(-8)}%00`)).toHaveLength(1);
    // Letters that mean something in SQL mean nothing here
    expect(await find(admin, "find=%25%25%25%25")).toEqual([]);
    expect(await detail(admin, businessId)).toMatchObject({
      owner: { phone, appOn: false },
      liveKeys: 1,
      prices: [
        { service: "SMS", usual: "0.40", own: null },
        { service: "BRAND_SMS", usual: "0.65", own: null },
        { service: "CALL_MINUTE", usual: "0.60", own: null },
      ],
      sender: { on: null, asked: null },
      entries: [{ kind: "SMS" }, { kind: "ADJUSTMENT" }],
    });
  });

  it("shows the email someone gave, also before it is confirmed", async () => {
    const [{ browser: admin }, { form }] = [await newAdmin(), await signUp()];
    const [found] = await find(admin, `find=${form.phone}`);
    expect((await detail(admin, found?.id ?? "")).owner).toMatchObject({ email: form.email, emailVerified: false });
  });
});

describe("suspending a customer", () => {
  it("ends the login, the keys and the remembered devices at once, and tells them why", async () => {
    const [{ browser: admin, userId: adminId }, { browser, software, businessId, userId, phone }] = [await newAdmin(), await newSoftware()];
    await prisma.verification.create({ data: { identifier: `trust-device-${userId}`, value: userId, expiresAt: new Date(Date.now() + 60_000) } });
    const answers = await Promise.all([1, 2].map(() => admin.write(`/admin/customers/${businessId}/suspend`, { reason })));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["ALREADY_DONE", undefined]);
    await backgroundDone();
    expect((await browser.get("/me")).status).toBe(401);
    expect((await new Browser().post("/login", { identifier: phone, password: PASSWORD })).body.code).toBe("ACCOUNT_SUSPENDED");
    expect((await software.send("/sms", parcel)).status).toBe(403);
    expect(await prisma.verification.count({ where: { value: userId } })).toBe(0);
    expect(lastSms(phone)).toBe(smsText.suspended("bn", reason));
    expect(await prisma.activityLog.findMany({ where: { businessId, action: "customer.suspended" } })).toMatchObject([{ userId: adminId, note: reason }]);
    expect((await find(admin, `find=${phone.slice(-8)}&tab=suspended`)).map(({ id }) => id)).toEqual([businessId]);
  });

  it("is undone only with the password, and then everything works again", async () => {
    const [{ browser: admin }, { software, businessId, phone }] = [await newAdmin(), await newSoftware()];
    await admin.write(`/admin/customers/${businessId}/suspend`, { reason });
    expect((await admin.write(`/admin/customers/${businessId}/allow`, { password: WRONG })).body.code).toBe("WRONG_PASSWORD");
    expect((await software.send("/sms", parcel)).status).toBe(403);
    expect((await admin.write(`/admin/customers/${businessId}/allow`, { password: PASSWORD })).status).toBe(200);
    expect((await software.send("/sms", parcel)).status).toBe(201);
    expect((await new Browser().post("/login", { identifier: phone, password: PASSWORD })).body.data.step).toBe("code");
  });

  it("leaves nothing open that was started before, also after they are let back in", async () => {
    const [{ browser: admin }, { browser, businessId, userId, email }] = [await newAdmin(), await newCustomer()];
    const thief = `thief-${userId}@example.com`;
    await browser.write("/account/email", { email: thief, password: PASSWORD });
    const token = lastToken(thief, "confirm-email");
    await admin.write(`/admin/customers/${businessId}/suspend`, { reason });
    expect((await new Browser().post("/email/confirm", { token })).body.code).toBe("LINK_EXPIRED");
    // A login that was just being made when we shut them out
    const session = { userId, token: randomUUID(), expiresAt: new Date(Date.now() + 60_000) };
    await prisma.session.create({ data: session });
    await admin.write(`/admin/customers/${businessId}/allow`, { password: PASSWORD });
    expect((await new Browser().post("/email/confirm", { token })).body.code).toBe("LINK_EXPIRED");
    expect(await prisma.session.count({ where: { userId } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: userId } })).toMatchObject({ email, pendingEmail: null, status: "ACTIVE" });
  });

  it("pauses their campaigns, and those stay paused when they are let back in", async () => {
    const [{ browser: admin }, { businessId }] = [await newAdmin(), await newCustomer()];
    const form = { businessId, name: "Winter", text: "Hello", startAt: new Date() };
    const [running, held] = await Promise.all([
      prisma.campaign.create({ data: { ...form, status: "ACTIVE" } }),
      prisma.campaign.create({ data: { ...form, status: "REVIEW" } }),
    ]);
    const stateOf = async ({ id }: { id: string }) => (await prisma.campaign.findUniqueOrThrow({ where: { id } })).status;
    await admin.write(`/admin/customers/${businessId}/suspend`, { reason });
    expect(await stateOf(running)).toBe("PAUSED");
    expect((await admin.write(`/admin/campaigns/${held.id}/release`)).status).toBe(200);
    expect(await stateOf(held)).toBe("PAUSED");
    await admin.write(`/admin/customers/${businessId}/allow`, { password: PASSWORD });
    expect(await stateOf(running)).toBe("PAUSED");
  });
});

describe("a price of their own", () => {
  const setPrice = async (admin: Browser, id: string, SMS: string | null, password = PASSWORD) =>
    (await admin.change(`/admin/customers/${id}/prices`, { SMS, BRAND_SMS: null, CALL_MINUTE: null, monthFee: null, password })).body.code;

  it("counts for the next SMS, and the customer sees it", async () => {
    const [{ browser: admin }, { browser, software, businessId }] = [await newAdmin(), await newSoftware()];
    expect(await setPrice(admin, businessId, "0.35")).toBeUndefined();
    await software.send("/sms", parcel);
    expect((await browser.read("/wallet")).body.data).toMatchObject({ balance: "99.65", prices: { SMS: { now: "0.35", next: null } } });
    expect(await detail(admin, businessId)).toMatchObject({ smsPrice: "0.35", prices: [{ own: "0.35" }, { own: null }, { own: null }] });
    expect((await everyPage<CustomerView>(admin, "/admin/customers?tab=ownprice")).map(({ id }) => id)).toContain(businessId);
    expect(await prisma.activityLog.findFirst({ where: { businessId, action: "price.agreed" } })).toMatchObject({ note: "SMS - > 0.35" });
    expect(await setPrice(admin, businessId, null)).toBeUndefined();
    await software.send("/sms", parcel);
    expect((await browser.read("/wallet")).body.data.balance).toBe("99.25");
  });

  it("needs the password and a real amount", async () => {
    const [{ browser: admin }, { businessId }] = [await newAdmin(), await newCustomer()];
    expect(await setPrice(admin, businessId, "0.35", WRONG)).toBe("WRONG_PASSWORD");
    for (const odd of ["-1", "abc", "0.355", ""]) expect(await setPrice(admin, businessId, odd)).toBe("VALIDATION_FAILED");
    expect((await detail(admin, businessId)).prices.every(({ own }) => own === null)).toBe(true);
  });
});

it("a lost authenticator app can be turned off, which logs the lost phone out, and login codes come by SMS again", async () => {
  const [{ browser: admin }, { browser, businessId, userId, phone }] = [await newAdmin(), await newCustomer()];
  await prisma.twoFactor.update({ where: { userId }, data: { verified: true } });
  await prisma.verification.create({ data: { identifier: `trust-device-${userId}`, value: userId, expiresAt: new Date(Date.now() + 60_000) } });
  const off = async (password: string) => (await admin.write(`/admin/customers/${businessId}/app-off`, { password })).body.code;
  expect(await off(WRONG)).toBe("WRONG_PASSWORD");
  expect(await off(PASSWORD)).toBeUndefined();
  expect(await off(PASSWORD)).toBe("ALREADY_DONE");
  expect((await browser.get("/me")).status).toBe(401);
  expect(await prisma.verification.count({ where: { value: userId } })).toBe(0);
  await backgroundDone();
  expect(lastSms(phone)).toBe(smsText.appOff("bn"));
  expect((await new Browser().post("/login", { identifier: phone, password: PASSWORD })).body.data.step).toBe("code");
  expect(lastCode(phone)).toMatch(/^\d{6}$/);
});

it("the log shows who did what, and only one customer's when asked", async () => {
  const [{ browser: admin }, { businessId }] = [await newAdmin(), await newCustomer()];
  await admin.write(`/admin/customers/${businessId}/suspend`, { reason });
  const read = async (query: string) => (await admin.read(`/admin/log?${query}`)).body.data as { action: string }[];
  expect(await read(`customer=${businessId}`)).toMatchObject([{ action: "customer.suspended", note: reason, who: { name: "Sadia", role: "SUPER_ADMIN" } }]);
  expect(await read(`customer=${businessId}&tab=money`)).toEqual([]);
  const team = (await read("tab=team")) as unknown as { who: { role: string } }[];
  expect(new Set(team.map(({ who }) => who.role))).toEqual(new Set(["SUPER_ADMIN"]));

  const file = (await admin.read(`/admin/log/file?customer=${businessId}`)).body.data;
  expect(file).toMatchObject([{ action: "customer.suspended", note: reason }]);
  expect((await read(`customer=${businessId}`)).map(({ action }) => action)).toEqual(["log.downloaded", "customer.suspended"]);
});

describe("correcting who a customer is", () => {
  it("moves the login to another number, logs everyone out and tells the old number", async () => {
    const [{ browser: admin, userId: adminId }, { browser, businessId, userId, phone: old }] = [await newAdmin(), await newCustomer()];
    const phone = saved(newForm().phone);
    const change = { phone, reason: "Saw the NID on a video call", password: PASSWORD };
    expect((await admin.change(`/admin/customers/${businessId}/phone`, { ...change, password: WRONG })).body.code).toBe("WRONG_PASSWORD");
    expect((await admin.change(`/admin/customers/${businessId}/phone`, { ...change, phone: "12345" })).status).toBe(400);
    expect((await admin.change(`/admin/customers/${businessId}/phone`, change)).status).toBe(200);
    await backgroundDone();
    expect((await browser.get("/me")).status).toBe(401);
    expect(lastSms(old)).toBe(smsText.phoneLeft("bn"));
    expect(lastSms(phone)).toBe(smsText.phoneNew("bn"));
    // The code goes to the new number now, and the old one is nobody's
    const again = new Browser();
    expect((await again.post("/login", { identifier: old, password: PASSWORD })).body.code).toBe("WRONG_LOGIN");
    expect((await again.post("/login", { identifier: phone, password: PASSWORD })).body.data).toMatchObject({ step: "code" });
    expect((await again.post("/login/verify", { code: lastCode(phone), rememberDevice: false })).status).toBe(200);
    expect((await admin.change(`/admin/customers/${businessId}/phone`, change)).body.code).toBe("ALREADY_DONE");
    const [log] = await prisma.activityLog.findMany({ where: { businessId, action: "phone.changed" } });
    expect(log).toMatchObject({ userId: adminId, note: `${old} > ${phone}: ${change.reason}` });
    expect(await prisma.verification.count({ where: { value: userId } })).toBe(0);
  });

  it("takes no number that someone else has, and leaves the old one free for a new account", async () => {
    const [{ browser: admin }, { form }, other] = [await newAdmin(), await signUp(), await newCustomer()];
    const [found] = await find(admin, `find=${form.phone}`);
    const change = (phone: string) => admin.change(`/admin/customers/${found?.id}/phone`, { phone, reason: "Lost the SIM", password: PASSWORD });
    expect((await change(other.phone)).body.code).toBe("PHONE_TAKEN");
    expect((await change(newForm().phone)).status).toBe(200);
    await backgroundDone();
    await signUp({ ...newForm(), phone: form.phone });
    expect(await find(admin, `find=${form.phone}`)).toHaveLength(1);
  });

  it("sends a link to a corrected email, which then works for a new password", async () => {
    const [{ browser: admin }, { form }] = [await newAdmin(), await signUp()];
    const [found] = await find(admin, `find=${form.phone}`);
    const email = newForm().email;
    const change = (password: string) => admin.change(`/admin/customers/${found?.id}/email`, { email, reason: "Wrote from their own number", password });
    expect((await change(WRONG)).body.code).toBe("WRONG_PASSWORD");
    expect((await change(PASSWORD)).status).toBe(200);
    await backgroundDone();
    const visitor = new Browser();
    expect((await visitor.post("/email/confirm", { token: lastToken(form.email, "confirm-email") })).body.code).toBe("LINK_EXPIRED");
    expect((await visitor.post("/email/confirm", { token: lastToken(email, "confirm-email") })).status).toBe(200);
    await visitor.post("/password/forgot", { email });
    expect(lastToken(email, "reset-password")).toBeTruthy();
    expect((await change(PASSWORD)).body.code).toBe("ALREADY_DONE");
  });

  it("gives the business another name, but never ours", async () => {
    const [{ browser: admin }, { browser, businessId }] = [await newAdmin(), await newCustomer()];
    const change = (name: string) => admin.change(`/admin/customers/${businessId}/name`, { name, password: PASSWORD });
    expect((await change("Tipun Support")).status).toBe(400);
    expect((await change("Rahim Traders")).status).toBe(200);
    expect((await change("Rahim Traders")).body.code).toBe("ALREADY_DONE");
    expect((await browser.get("/me")).body.data.business.name).toBe("Rahim Traders");
    await admin.write(`/admin/customers/${businessId}/suspend`, { reason });
    expect((await change("Karim Traders")).body.code).toBe("ALREADY_DONE");
  });
});
