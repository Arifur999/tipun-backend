import { createHmac, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  Browser,
  fillUp,
  lastCode,
  lastSms,
  lastToken,
  logIn,
  mailSent,
  newCustomer,
  newForm,
  PASSWORD,
  saved,
  signUpConfirmed,
} from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { LIMITS } from "../auth/auth.limits.js";
import type { AccountView, AppSetup } from "./account.interface.js";
import { ACCOUNT_LIMITS } from "./account.limits.js";

const NEW_PASSWORD = "mango-rickshaw-9-delta";
const WRONG = "not-the-password-9";

const account = async (browser: Browser) => (await browser.read("/account")).body.data as AccountView;
const login = (browser: Browser, identifier: string, password = PASSWORD) => browser.post("/login", { identifier, password });
const isIn = async (browser: Browser) => (await browser.get("/me")).status === 200;

/** What the app on the phone shows. `ago` is how many half minutes back. */
function appCode(secret: string, ago = 0) {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/=+$/, "")].map((letter) => letters.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) - ago));
  const mac = createHmac("sha1", key).update(time).digest();
  const number = mac.readUInt32BE((mac.at(-1) ?? 0) & 15) & 0x7fffffff;
  return (number % 1_000_000).toString().padStart(6, "0");
}
const notFrom = (secret: string) => ["000000", "111111", "222222", "333333"].find((code) => ![-1, 0, 1].some((ago) => appCode(secret, ago) === code)) ?? "";

/** A customer whose login asks for the app. The code of a minute ago is still unused, and so are the backup codes. */
async function withApp() {
  const customer = await newCustomer();
  const setup = (await customer.browser.write("/account/app", { password: PASSWORD })).body.data as AppSetup;
  const firstCode = appCode(setup.secret);
  const confirmed = await customer.browser.write("/account/app/confirm", { code: firstCode });
  if (confirmed.status !== 200) throw new Error(JSON.stringify(confirmed.body));
  return { ...customer, ...setup, firstCode };
}

describe("changing the password", () => {
  it("logs every other device out, forgets remembered ones and tells the owner", async () => {
    const { form } = await signUpConfirmed();
    const { browser } = await logIn(form.phone);
    const { browser: other } = await logIn(form.phone, true);
    const response = await browser.write("/account/password", { password: PASSWORD, newPassword: NEW_PASSWORD });
    expect(response.status).toBe(200);
    expect([await isIn(browser), await isIn(other)]).toEqual([true, false]);
    expect((await login(new Browser(), form.phone)).body.code).toBe("WRONG_LOGIN");
    // Remembered before, but now it needs a code again
    expect((await login(other, form.phone, NEW_PASSWORD)).body.data.step).toBe("code");
    await backgroundDone();
    expect(Date.now() - new Date((await account(browser)).passwordChangedAt).getTime()).toBeLessThan(20_000);
  });

  it("needs the old password, a good new one, and stops guessing", async () => {
    const { browser, userId, phone } = await newCustomer();
    const change = async (password: string, newPassword = NEW_PASSWORD) => (await browser.write("/account/password", { password, newPassword })).body.code;
    expect(await change(WRONG)).toBe("WRONG_PASSWORD");
    expect(await change(PASSWORD, `${phone.slice(3)}abc`)).toBe("WEAK_PASSWORD");
    expect(await change(PASSWORD, "short")).toBe("VALIDATION_FAILED");
    await fillUp(ACCOUNT_LIMITS.password, userId);
    expect(await change(PASSWORD)).toBe("TOO_MANY_TRIES");
    expect(await isIn(browser)).toBe(true);
  });

  it("needs a login", async () => {
    for (const path of ["/account/password", "/account/email", "/account/app", "/account/app/off"])
      expect((await new Browser().write(path, { password: PASSWORD })).status).toBe(401);
  });
});

describe("changing the email", () => {
  it("keeps the old one working until the new mailbox is opened, then tells the old one", async () => {
    const { browser, email: old } = await newCustomer();
    const { email } = newForm();
    expect((await browser.write("/account/email", { email, password: PASSWORD })).status).toBe(200);
    expect((await browser.get("/me")).body.data).toMatchObject({ email: old, emailVerified: true, newEmail: email });
    expect((await login(new Browser(), old)).status).toBe(200);
    expect((await login(new Browser(), email)).body.code).toBe("WRONG_LOGIN");

    await new Browser().post("/password/forgot", { email: old });
    const resetLink = lastToken(old, "reset-password");
    expect((await new Browser().post("/email/confirm", { token: lastToken(email, "confirm-email") })).status).toBe(200);
    await backgroundDone();
    expect((await browser.get("/me")).body.data).toMatchObject({ email, emailVerified: true, newEmail: null });
    expect((await login(new Browser(), email)).status).toBe(200);
    expect(mailSent.mock.calls.some(([{ to, text }]) => to === old && text.includes(email))).toBe(true);
    // Whoever has the old mailbox cannot use a link that was already on its way
    expect((await new Browser().post("/password/reset", { token: resetLink, password: NEW_PASSWORD })).body.code).toBe("LINK_EXPIRED");
  });

  it("puts a wrongly typed first email right, and the old link confirms nothing", async () => {
    const { browser, userId } = await newCustomer();
    const [typo, right] = [newForm().email, newForm().email];
    await prisma.user.update({ where: { id: userId }, data: { emailVerified: false, pendingEmail: typo, email: `${userId}@phone.tipun.invalid` } });
    await browser.post("/email/resend");
    await browser.write("/account/email", { email: right, password: PASSWORD });
    expect((await browser.get("/me")).body.data).toMatchObject({ email: right, emailVerified: false, newEmail: null });
    expect((await new Browser().post("/email/confirm", { token: lastToken(typo, "confirm-email") })).body.code).toBe("LINK_EXPIRED");
    expect((await new Browser().post("/email/confirm", { token: lastToken(right, "confirm-email") })).status).toBe(200);
  });

  it("drops the change when the current one is typed, and needs the password", async () => {
    const { browser, email: old } = await newCustomer();
    const { email } = newForm();
    expect((await browser.write("/account/email", { email, password: WRONG })).body.code).toBe("WRONG_PASSWORD");
    await browser.write("/account/email", { email, password: PASSWORD });
    expect((await browser.write("/account/email", { email: old, password: PASSWORD })).body.data).toEqual({ sent: false });
    expect((await browser.get("/me")).body.data).toMatchObject({ email: old, newEmail: null });
    expect((await new Browser().post("/email/confirm", { token: lastToken(email, "confirm-email") })).body.code).toBe("LINK_EXPIRED");
  });
});

describe("someone who knew the old password", () => {
  /** They asked for their own address, and its link waits in their mailbox */
  async function withThief() {
    const { form, browser } = await signUpConfirmed();
    const thief = newForm().email;
    expect((await browser.write("/account/email", { email: thief, password: PASSWORD })).body.data).toEqual({ sent: true });
    return { browser, email: form.email, link: lastToken(thief, "confirm-email") };
  }
  const open = async (token: string | null) => (await new Browser().post("/email/confirm", { token })).body.code;

  it("cannot take the email after the password was changed", async () => {
    const { browser, email, link } = await withThief();
    await browser.write("/account/password", { password: PASSWORD, newPassword: NEW_PASSWORD });
    expect(await open(link)).toBe("LINK_EXPIRED");
    expect((await browser.get("/me")).body.data).toMatchObject({ email, newEmail: null });
  });

  it("cannot take it after a reset by mail either", async () => {
    const { email, link } = await withThief();
    await new Browser().post("/password/forgot", { email });
    expect((await new Browser().post("/password/reset", { token: lastToken(email, "reset-password"), password: NEW_PASSWORD })).status).toBe(200);
    await backgroundDone();
    expect(await open(link)).toBe("LINK_EXPIRED");
  });

  it("cannot confirm the first email of an account that never had one", async () => {
    const { browser, userId } = await newCustomer();
    await prisma.user.update({ where: { id: userId }, data: { emailVerified: false, email: `${userId}@phone.tipun.invalid` } });
    const thief = newForm().email;
    await browser.write("/account/email", { email: thief, password: PASSWORD });
    await browser.write("/account/password", { password: PASSWORD, newPassword: NEW_PASSWORD });
    expect(await open(lastToken(thief, "confirm-email"))).toBe("LINK_EXPIRED");
  });
});

describe("devices", () => {
  it("shows every login and logs one out, which then needs a code again", async () => {
    const { form } = await signUpConfirmed();
    const { browser } = await logIn(form.phone, true);
    const { browser: phone } = await logIn(form.phone, true);
    const { devices } = await account(browser);
    expect(devices).toHaveLength(3);
    expect(devices.filter(({ isThis }) => isThis)).toMatchObject([{ ip: browser.ip }]);

    const lost = devices.find(({ ip }) => ip === phone.ip);
    expect((await browser.remove(`/account/devices/${lost?.id}`)).status).toBe(200);
    expect([await isIn(browser), await isIn(phone)]).toEqual([true, false]);
    expect((await login(phone, form.phone)).body.data.step).toBe("code");
    // This one is still remembered
    expect((await login(browser, form.phone)).body.data.step).toBe("done");
  });

  it("shows the network of a long address in its short form", async () => {
    const { browser, userId } = await newCustomer();
    await prisma.session.updateMany({ where: { userId }, data: { ipAddress: "2001:0db8:0001:0002:0000:0000:0000:0000" } });
    expect((await account(browser)).devices).toMatchObject([{ ip: "2001:db8:1:2" }]);
  });

  it("logs all the others out in one go", async () => {
    const { form, browser: first } = await signUpConfirmed();
    const { browser } = await logIn(form.phone);
    expect((await browser.remove("/account/devices")).status).toBe(200);
    expect([await isIn(browser), await isIn(first)]).toEqual([true, false]);
    expect((await account(browser)).devices).toHaveLength(1);
  });

  it("also knows of a remembered browser that is logged out, and forgets it", async () => {
    const { form, browser } = await signUpConfirmed();
    const { browser: old } = await logIn(form.phone, true);
    await old.post("/logout");
    expect(await account(browser)).toMatchObject({ devices: [{ isThis: true }], remembered: 1 });
    expect((await browser.remove("/account/devices")).status).toBe(200);
    expect((await account(browser)).remembered).toBe(0);
    expect((await login(old, form.phone)).body.data.step).toBe("code");
  });

  it("does not touch someone else's login, or this one", async () => {
    const [mine, other] = [await newCustomer(), await newCustomer()];
    const [theirs] = (await account(other.browser)).devices;
    expect((await mine.browser.remove(`/account/devices/${theirs?.id}`)).body.code).toBe("NOT_FOUND");
    expect(await isIn(other.browser)).toBe(true);
    const [own] = (await account(mine.browser)).devices;
    expect((await mine.browser.remove(`/account/devices/${own?.id}`)).body.code).toBe("NOT_ALLOWED");
  });

  it("forgets no remembered browser when the device is not there", async () => {
    const { form } = await signUpConfirmed();
    const [{ browser }, { browser: remembered }] = [await logIn(form.phone, true), await logIn(form.phone, true)];
    expect((await browser.remove(`/account/devices/${randomUUID()}`)).body.code).toBe("NOT_FOUND");
    expect((await login(remembered, form.phone)).body.data.step).toBe("done");
  });
});

describe("the authenticator app", () => {
  it("is asked for at login once its first code was right, and no code goes out by SMS", async () => {
    const { browser, phone, secret, url, backupCodes } = await withApp();
    expect(url).toBe(`otpauth://totp/Tipun:${phone.slice(3)}?secret=${secret}&issuer=Tipun`);
    expect(new Set(backupCodes).size).toBe(10);
    expect((await account(browser)).app).toEqual({ on: true, backupCodes: 10 });

    const visitor = new Browser();
    expect((await login(visitor, phone)).body.data).toEqual({ step: "app" });
    await backgroundDone();
    expect(lastCode(phone)).toBe("");
    expect((await visitor.post("/login/resend")).body.code).toBe("NOT_ALLOWED");
    const code = appCode(secret, 1);
    expect((await visitor.post("/login/verify", { code: `${code.slice(0, 3)} ${code.slice(3)}`, rememberDevice: false })).status).toBe(200);
    expect(await isIn(visitor)).toBe(true);
    await backgroundDone();
    expect(lastSms(phone)).toBe(smsText.newLogin("bn"));
  });

  it("is also asked for in a browser that was remembered before", async () => {
    const { form } = await signUpConfirmed();
    const { browser } = await logIn(form.phone, true);
    expect((await login(browser, form.phone)).body.data.step).toBe("done");
    const { secret } = (await browser.write("/account/app", { password: PASSWORD })).body.data as AppSetup;
    expect((await browser.write("/account/app/confirm", { code: appCode(secret) })).status).toBe(200);
    expect((await login(browser, form.phone)).body.data.step).toBe("app");
  });

  it("logs every other device out when it is turned on", async () => {
    const { form, browser: old } = await signUpConfirmed();
    const { browser } = await logIn(form.phone);
    const { secret } = (await browser.write("/account/app", { password: PASSWORD })).body.data as AppSetup;
    await browser.write("/account/app/confirm", { code: appCode(secret) });
    expect([await isIn(browser), await isIn(old)]).toEqual([true, false]);
  });

  it("changes nothing until the first code was right", async () => {
    const { browser, phone } = await newCustomer();
    expect((await browser.write("/account/app/confirm", { code: "123456" })).body.code).toBe("STEP_EXPIRED");
    const { secret } = (await browser.write("/account/app", { password: PASSWORD })).body.data as AppSetup;
    expect((await browser.write("/account/app/confirm", { code: notFrom(secret) })).body.code).toBe("WRONG_CODE");
    expect((await account(browser)).app.on).toBe(false);
    expect((await login(new Browser(), phone)).body.data.step).toBe("code");
  });

  it("takes the same code only once", async () => {
    const { phone, secret, firstCode } = await withApp();
    const [first, second] = [new Browser(), new Browser()];
    await login(first, phone);
    await login(second, phone);
    // The one that turned the app on
    expect((await first.post("/login/verify", { code: firstCode, rememberDevice: false })).body.code).toBe("WRONG_CODE");
    const code = appCode(secret, 1);
    expect((await first.post("/login/verify", { code, rememberDevice: false })).status).toBe(200);
    expect((await second.post("/login/verify", { code, rememberDevice: false })).body.code).toBe("WRONG_CODE");
  });

  it("takes each backup code once", async () => {
    const { browser, phone, backupCodes } = await withApp();
    const tryCode = async (code = "") => {
      const visitor = new Browser();
      await login(visitor, phone);
      return visitor.post("/login/verify", { code, rememberDevice: false });
    };
    expect((await tryCode(backupCodes[0])).status).toBe(200);
    expect((await tryCode(backupCodes[0])).body.code).toBe("WRONG_CODE");
    expect((await tryCode(backupCodes[1])).status).toBe(200);
    expect((await account(browser)).app.backupCodes).toBe(8);
  });

  it("lets one in when the same backup code comes twice at once", async () => {
    const { phone, backupCodes } = await withApp();
    const visitors = [new Browser(), new Browser(), new Browser()];
    for (const visitor of visitors) await login(visitor, phone);
    const answers = await Promise.all(visitors.map((visitor) => visitor.post("/login/verify", { code: backupCodes[0], rememberDevice: false })));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["WRONG_CODE", "WRONG_CODE", undefined]);
  });

  it("locks after five wrong codes and writes it down", async () => {
    const { browser, phone, secret } = await withApp();
    const visitor = new Browser();
    await login(visitor, phone);
    const answers = [];
    for (let n = 0; n < 6; n++) answers.push((await visitor.post("/login/verify", { code: notFrom(secret), rememberDevice: false })).body.code);
    expect(answers.slice(0, 5)).toEqual(Array(5).fill("WRONG_CODE"));
    expect(answers[5]).toBe("ACCOUNT_LOCKED");
    const [latest] = (await browser.read("/safety/activity")).body.data;
    expect(latest).toMatchObject({ action: "login.code_blocked", by: "UNKNOWN", ip: visitor.ip });
  });

  it("goes off only with the password and a code, and then the SMS comes back", async () => {
    const { browser, phone, secret, backupCodes } = await withApp();
    const off = async (password: string, code = "") => (await browser.write("/account/app/off", { password, code })).body.code;
    expect(await off(WRONG, backupCodes[0])).toBe("WRONG_PASSWORD");
    expect(await off(PASSWORD, notFrom(secret))).toBe("WRONG_CODE");
    expect(await off(PASSWORD)).toBe("VALIDATION_FAILED");
    expect((await login(new Browser(), phone)).body.data.step).toBe("app");
    expect(await off(PASSWORD, backupCodes[0])).toBeUndefined();
    await backgroundDone();
    expect(lastSms(phone)).toBe(smsText.appOff("bn"));
    expect((await login(new Browser(), phone)).body.data.step).toBe("code");
    expect((await prisma.twoFactor.findFirstOrThrow({ where: { user: { phone } } })).backupCodes).toBe("");
  });

  it("gives new backup codes and forgets the old ones", async () => {
    const { browser, phone, backupCodes } = await withApp();
    const fresh = (await browser.write("/account/app/backup-codes", { password: PASSWORD, code: backupCodes[0] })).body.data as string[];
    expect(fresh).toHaveLength(10);
    const visitor = new Browser();
    await login(visitor, phone);
    expect((await visitor.post("/login/verify", { code: backupCodes[1], rememberDevice: false })).body.code).toBe("WRONG_CODE");
    expect((await visitor.post("/login/verify", { code: fresh[0], rememberDevice: false })).status).toBe(200);
  });

  it("cannot be set up a second time over the first", async () => {
    const { browser } = await withApp();
    expect((await browser.write("/account/app", { password: PASSWORD })).body.code).toBe("APP_ALREADY_ON");
  });

  it("keeps the secret and the codes out of the database in plain text", async () => {
    const { phone, secret, backupCodes } = await withApp();
    const row = JSON.stringify(await prisma.twoFactor.findFirstOrThrow({ where: { user: { phone } } }));
    for (const value of [secret, ...backupCodes]) expect(row).not.toContain(value);
  });
});

describe("a blocked login", () => {
  it("is written down once, for the owner to see", async () => {
    const { browser, phone } = await newCustomer();
    const stranger = new Browser();
    for (let n = 0; n < LIMITS.loginHere.max + 2; n++) await login(stranger, phone, WRONG);
    await backgroundDone();
    const seen = (await browser.read("/safety/activity")).body.data as { action: string }[];
    expect(seen).toMatchObject([{ action: "login.blocked", by: "UNKNOWN", ip: stranger.ip }]);
    expect(saved(phone.slice(3))).toBe(phone);
  });
});
