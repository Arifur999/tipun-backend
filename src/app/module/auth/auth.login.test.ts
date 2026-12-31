import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../../app.js";
import { Browser, countSms, lastCode, mailSent, PASSWORD, saved, signUp, wrongCode } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";

const login = (browser: Browser, identifier: string, password = PASSWORD) => browser.post("/login", { identifier, password });

/** Password and code, on a browser that has never been here. */
async function logIn(phone: string, rememberDevice = false) {
  const browser = new Browser();
  await login(browser, phone);
  const response = await browser.post("/login/verify", { code: lastCode(saved(phone)), rememberDevice });
  return { browser, response };
}

describe("login", () => {
  it.each(["phone", "email"] as const)("asks for a code after the right password, with the %s", async (field) => {
    const { form } = await signUp();
    const browser = new Browser();
    const first = await login(browser, form[field]);
    expect(first.body.data).toEqual({ step: "code", phone: `017•••••${form.phone.slice(-3)}` });
    expect((await browser.get("/me")).status).toBe(401);

    const second = await browser.post("/login/verify", { code: lastCode(saved(form.phone)), rememberDevice: false });
    expect(second.status).toBe(200);
    expect((await browser.get("/me")).body.data.email).toBe(form.email);
  });

  it("gives the same answer for a wrong password and an unknown number", async () => {
    const { form } = await signUp();
    const wrong = await login(new Browser(), form.phone, "not-the-password-9");
    const unknown = await login(new Browser(), "01999999999", "not-the-password-9");
    expect([wrong.status, wrong.body.code]).toEqual([401, "WRONG_LOGIN"]);
    expect([unknown.status, unknown.body.code]).toEqual([401, "WRONG_LOGIN"]);
  });

  it("stops after five wrong passwords from one place, while the owner can still get in from another", async () => {
    const { form } = await signUp();
    const attacker = new Browser();
    for (let i = 0; i < 5; i++) expect((await login(attacker, form.phone, `wrong-password-${i}`)).body.code).toBe("WRONG_LOGIN");
    expect((await login(attacker, form.phone)).body.code).toBe("TOO_MANY_TRIES");
    expect((await login(new Browser(), form.phone)).body.data.step).toBe("code");
  });

  it("locks the second step after five wrong codes, even with a new code", async () => {
    const { form } = await signUp();
    const browser = new Browser();
    await login(browser, form.phone);
    const wrong = wrongCode(lastCode(saved(form.phone)));
    for (let i = 0; i < 5; i++) expect((await browser.post("/login/verify", { code: wrong, rememberDevice: false })).body.code).toBe("WRONG_CODE");

    expect((await browser.post("/login/resend")).status).toBe(200);
    const right = { code: lastCode(saved(form.phone)), rememberDevice: false };
    expect((await browser.post("/login/verify", right)).body.code).toBe("ACCOUNT_LOCKED");
  });

  it("needs the password step first", async () => {
    const browser = new Browser();
    expect((await browser.post("/login/verify", { code: "123456", rememberDevice: false })).body.code).toBe("STEP_EXPIRED");
    expect((await browser.post("/login/resend")).body.code).toBe("STEP_EXPIRED");
  });

  it("skips the code on a remembered device, and only for that person", async () => {
    const { form } = await signUp();
    const { form: other } = await signUp();
    const { browser } = await logIn(form.phone, true);
    await browser.post("/logout");

    const before = countSms(saved(form.phone));
    expect((await login(browser, form.phone)).body.data).toEqual({ step: "done" });
    expect(countSms(saved(form.phone))).toBe(before);
    expect((await browser.get("/me")).status).toBe(200);

    await browser.post("/logout");
    expect((await login(browser, other.phone)).body.data.step).toBe("code");
  });

  it("asks for the code again when the device was not remembered", async () => {
    const { form } = await signUp();
    const { browser } = await logIn(form.phone);
    await browser.post("/logout");
    expect((await login(browser, form.phone)).body.data.step).toBe("code");
  });

  it("works while someone else is still logged in on the same browser", async () => {
    const { browser } = await signUp();
    const { form } = await signUp();
    await login(browser, form.phone);
    expect((await browser.post("/login/verify", { code: lastCode(saved(form.phone)), rememberDevice: false })).status).toBe(200);
    expect((await browser.get("/me")).body.data.email).toBe(form.email);
  });
});

describe("session", () => {
  it("ends on the server at logout, so a copied cookie stops working too", async () => {
    const { browser } = await signUp();
    const copy = new Browser();
    for (const [name, value] of browser.cookies) copy.cookies.set(name, value);
    expect((await copy.get("/me")).status).toBe(200);
    expect((await browser.post("/logout")).status).toBe(200);
    expect((await copy.get("/me")).status).toBe(401);
  });

  it("shuts a suspended person out at once and keeps them out", async () => {
    const { browser, form } = await signUp();
    await prisma.user.update({ where: { email: form.email }, data: { status: "SUSPENDED" } });
    expect((await browser.get("/me")).status).toBe(401);
    expect((await login(new Browser(), form.phone)).body.code).toBe("ACCOUNT_SUSPENDED");
    expect((await login(new Browser(), form.phone, "not-the-password-9")).body.code).toBe("WRONG_LOGIN");
  });

  it("hides the cookies from scripts on the page", async () => {
    const { form } = await signUp();
    const response = await login(new Browser(), form.phone);
    const cookies = response.headers["set-cookie"] as unknown as string[];
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies) expect(cookie).toMatch(/HttpOnly/i);
    for (const cookie of cookies) expect(cookie).toMatch(/SameSite=Lax/i);
  });
});

describe("password reset", () => {
  const linkFor = (email: string) =>
    new URL(/http\S+/.exec(mailSent.mock.calls.filter(([message]) => message.to === email).at(-1)?.[0].text ?? "")?.[0] ?? "http://none");

  it("changes the password, logs every device out and forgets remembered ones", async () => {
    const { browser, form } = await signUp();
    const { browser: remembered } = await logIn(form.phone, true);
    const visitor = new Browser();
    expect((await visitor.post("/password/forgot", { email: form.email })).status).toBe(200);

    const link = linkFor(form.email);
    expect(link.pathname).toBe("/en/reset-password");
    const token = link.searchParams.get("token");
    const password = "boat-lantern-42-tea";
    expect((await visitor.post("/password/reset", { token, password })).status).toBe(200);

    expect((await browser.get("/me")).status).toBe(401);
    expect((await login(new Browser(), form.phone)).body.code).toBe("WRONG_LOGIN");
    expect((await login(remembered, form.phone, password)).body.data.step).toBe("code");
    expect((await visitor.post("/password/reset", { token, password })).body.code).toBe("LINK_EXPIRED");
  });

  it("says the same for an email without an account, and mails nothing", async () => {
    const { form } = await signUp();
    const known = await new Browser().post("/password/forgot", { email: form.email });
    const unknown = await new Browser().post("/password/forgot", { email: "nobody-here@example.com" });
    expect([unknown.status, unknown.body]).toEqual([known.status, known.body]);
    expect(mailSent.mock.calls.some(([message]) => message.to === "nobody-here@example.com")).toBe(false);
  });

  it("keeps the link when the new password is too easy", async () => {
    const { form } = await signUp();
    const visitor = new Browser();
    await visitor.post("/password/forgot", { email: form.email });
    const token = linkFor(form.email).searchParams.get("token");
    expect((await visitor.post("/password/reset", { token, password: "password1234" })).body.code).toBe("WEAK_PASSWORD");
    expect((await visitor.post("/password/reset", { token, password: "boat-lantern-42-tea" })).status).toBe(200);
  });
});

describe("who may call", () => {
  it("answers only our website", async () => {
    const body = { identifier: "01712345678", password: PASSWORD };
    expect((await request(app).post("/api/v1/auth/login").send(body)).body.code).toBe("WEBSITE_ONLY");
    expect((await request(app).post("/api/v1/auth/login").set("x-web-key", "wrong").send(body)).body.code).toBe("WEBSITE_ONLY");
  });

  it("does not open Better Auth's own addresses", async () => {
    for (const path of ["/api/auth/sign-in/email", "/api/auth/sign-up/email", "/api/v1/auth/sign-up/email", "/api/auth/two-factor/disable"])
      expect((await request(app).post(path).send({})).status).toBeGreaterThanOrEqual(401);
  });

  it("hides what went wrong inside", async () => {
    const broken = await request(app).post("/api/v1/auth/login").set("Content-Type", "application/json").send("{ not json");
    expect(broken.body).toMatchObject({ success: false, code: "BAD_REQUEST" });
    expect(JSON.stringify(broken.body)).not.toContain("JSON at position");
  });
});
