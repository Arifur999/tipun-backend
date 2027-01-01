import { describe, expect, it } from "vitest";
import {
  Browser,
  countSms,
  fillUp,
  idOf,
  lastCode,
  logIn,
  newAdmin,
  PASSWORD,
  saved,
  signUp,
  signUpConfirmed,
  smsSent,
  wrongCode,
} from "../../../test/website.js";
import { LIMITS } from "./auth.limits.js";

const login = (browser: Browser, identifier: string, password = PASSWORD) => browser.post("/login", { identifier, password });

describe("login", () => {
  it.each(["phone", "email"] as const)("asks for a code after the right password, with the %s", async (field) => {
    const { form } = await signUpConfirmed();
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

  it("counts the number and the email of one account together", async () => {
    const { form } = await signUpConfirmed();
    const attacker = new Browser();
    for (const identifier of [form.phone, form.email, form.phone, form.email, form.phone]) await login(attacker, identifier, "wrong-password-1");
    expect((await login(attacker, form.email)).body.code).toBe("TOO_MANY_TRIES");
  });

  it("lets a remembered device in while strangers guess from everywhere", async () => {
    const { form } = await signUp();
    const { browser } = await logIn(form.phone, true);
    await browser.post("/logout");
    await fillUp(LIMITS.loginAnywhere, await idOf(form.phone));

    expect((await login(new Browser(), form.phone)).body.code).toBe("TOO_MANY_TRIES");
    expect((await login(browser, form.phone)).body.data).toEqual({ step: "done" });
  });

  it("lets a Super Admin in while strangers guess from everywhere, but not without the code", async () => {
    const { userId, phone } = await newAdmin();
    await fillUp(LIMITS.loginAnywhere, userId);
    const browser = new Browser();
    expect((await login(browser, phone)).body.data).toMatchObject({ step: "app", everyTime: true });
    expect((await browser.get("/me")).status).toBe(401);
    // Guessing from one place still ends after five
    const attacker = new Browser();
    for (let i = 0; i < 5; i++) await login(attacker, phone, `wrong-password-${i}`);
    expect((await login(attacker, phone)).body.code).toBe("TOO_MANY_TRIES");
  });

  it("does not show whose number belongs to a Super Admin once strangers have guessed too often", async () => {
    const [{ userId, phone }, { form }] = [await newAdmin(), await signUp()];
    await fillUp(LIMITS.loginAnywhere, userId);
    await fillUp(LIMITS.loginAnywhere, await idOf(form.phone));
    await fillUp(LIMITS.loginAnywhere, "+8801999999998");
    const codes = [];
    for (const number of [phone, form.phone, "+8801999999998"]) codes.push((await login(new Browser(), number, "not-the-password-9")).body.code);
    expect(codes).toEqual(["TOO_MANY_TRIES", "TOO_MANY_TRIES", "TOO_MANY_TRIES"]);
    // Nor does a customer learn that the password was right
    expect((await login(new Browser(), form.phone)).body.code).toBe("TOO_MANY_TRIES");
  });

  it("checks no more than five codes, also when many arrive at the same moment", async () => {
    const { form } = await signUp();
    const browser = new Browser();
    await login(browser, form.phone);
    const code = wrongCode(lastCode(saved(form.phone)));
    const guesses = await Promise.all(Array.from({ length: 9 }, () => browser.post("/login/verify", { code, rememberDevice: false })));
    expect(guesses.filter((guess) => guess.body.code === "WRONG_CODE").length).toBeLessThanOrEqual(5);
    expect((await browser.post("/login/verify", { code: lastCode(saved(form.phone)), rememberDevice: false })).status).toBe(429);
  });

  it("says so when the SMS could not be sent", async () => {
    const { form } = await signUp();
    smsSent.mockRejectedValueOnce(new Error("supplier is down"));
    expect((await login(new Browser(), form.phone)).body.code).toBe("SMS_NOT_SENT");
  });

  it("locks the second step after five wrong codes and sends no more of them", async () => {
    const { form } = await signUp();
    const browser = new Browser();
    await login(browser, form.phone);
    const wrong = wrongCode(lastCode(saved(form.phone)));
    for (let i = 0; i < 5; i++) expect((await browser.post("/login/verify", { code: wrong, rememberDevice: false })).body.code).toBe("WRONG_CODE");

    // A code would be useless now, so none is sent
    const sent = countSms(saved(form.phone));
    expect((await browser.post("/login/resend")).body.code).toBe("ACCOUNT_LOCKED");
    expect((await login(new Browser(), form.phone)).body.code).toBe("ACCOUNT_LOCKED");
    expect(countSms(saved(form.phone))).toBe(sent);
    expect((await browser.post("/login/verify", { code: lastCode(saved(form.phone)), rememberDevice: false })).body.code).toBe("ACCOUNT_LOCKED");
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
