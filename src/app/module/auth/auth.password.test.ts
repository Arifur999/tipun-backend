import { describe, expect, it } from "vitest";
import { Browser, fillUp, idOf, lastCode, lastToken, logIn, mailSent, PASSWORD, saved, signUp, signUpConfirmed } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { LIMITS } from "./auth.limits.js";

const login = (browser: Browser, identifier: string, password = PASSWORD) => browser.post("/login", { identifier, password });

describe("password reset", () => {
  const NEW_PASSWORD = "boat-lantern-42-tea";

  const askLink = async (email: string) => {
    const visitor = new Browser();
    await visitor.post("/password/forgot", { email });
    return { visitor, token: lastToken(email, "reset-password") };
  };

  it("changes the password, logs every device out and forgets remembered ones", async () => {
    const { browser, form } = await signUpConfirmed();
    const { browser: remembered } = await logIn(form.phone, true);
    const { visitor, token } = await askLink(form.email);
    expect((await visitor.post("/password/reset", { token, password: NEW_PASSWORD })).status).toBe(200);

    expect((await browser.get("/me")).status).toBe(401);
    expect((await login(new Browser(), form.phone)).body.code).toBe("WRONG_LOGIN");
    expect((await login(remembered, form.phone, NEW_PASSWORD)).body.data.step).toBe("code");
    expect((await visitor.post("/password/reset", { token, password: NEW_PASSWORD })).body.code).toBe("LINK_EXPIRED");
  });

  it("ends a login that was half done with the old password", async () => {
    const { form } = await signUpConfirmed();
    const thief = new Browser();
    await login(thief, form.phone);
    const code = lastCode(saved(form.phone));
    const { visitor, token } = await askLink(form.email);
    expect((await visitor.post("/password/reset", { token, password: NEW_PASSWORD })).status).toBe(200);
    expect((await thief.post("/login/verify", { code, rememberDevice: true })).body.code).toBe("STEP_EXPIRED");
    expect((await thief.get("/me")).status).toBe(401);
  });

  it("ends the other links as well once one is used", async () => {
    const { form } = await signUpConfirmed();
    const { token: older } = await askLink(form.email);
    const { visitor, token } = await askLink(form.email);
    expect((await visitor.post("/password/reset", { token, password: NEW_PASSWORD })).status).toBe(200);
    expect((await visitor.post("/password/reset", { token: older, password: PASSWORD })).body.code).toBe("LINK_EXPIRED");
  });

  it("lets the owner back in after someone used up the tries, the SMS and the codes", async () => {
    const { form } = await signUpConfirmed();
    const userId = await idOf(form.phone);
    for (const limit of [LIMITS.loginAnywhere, LIMITS.loginCode]) await fillUp(limit, userId);
    for (const limit of [LIMITS.loginSms, LIMITS.loginSmsPerDay]) await fillUp(limit, saved(form.phone));
    await prisma.twoFactor.update({ where: { userId }, data: { lockedUntil: new Date(Date.now() + 900_000), failedVerificationCount: 5 } });

    const { visitor, token } = await askLink(form.email);
    await visitor.post("/password/reset", { token, password: NEW_PASSWORD });
    expect((await login(visitor, form.phone, NEW_PASSWORD)).body.data.step).toBe("code");
    expect((await visitor.post("/login/verify", { code: lastCode(saved(form.phone)), rememberDevice: false })).status).toBe(200);
  });

  it("sends nothing to the stand-in of an account without a confirmed email", async () => {
    const { form } = await signUp();
    const { email } = await prisma.user.findUniqueOrThrow({ where: { phone: saved(form.phone) } });
    const { token } = await askLink(email);
    await backgroundDone();
    expect(email).toMatch(/\.invalid$/);
    expect(token).toBeNull();
  });

  it("keeps no usable link in the database", async () => {
    const { form } = await signUpConfirmed();
    const { token } = await askLink(form.email);
    expect(token).toBeTruthy();
    expect(await prisma.verification.count({ where: { identifier: { contains: token ?? "" } } })).toBe(0);
  });

  it("says the same for an email without an account, and mails nothing", async () => {
    const { form } = await signUpConfirmed();
    const known = await new Browser().post("/password/forgot", { email: form.email });
    const unknown = await new Browser().post("/password/forgot", { email: "nobody-here@example.com" });
    expect([unknown.status, unknown.body]).toEqual([known.status, known.body]);
    expect(mailSent.mock.calls.some(([message]) => message.to === "nobody-here@example.com")).toBe(false);
  });

  it("keeps the link when the new password is too easy", async () => {
    const { form } = await signUpConfirmed();
    const { visitor, token } = await askLink(form.email);
    expect((await visitor.post("/password/reset", { token, password: "password1234" })).body.code).toBe("WEAK_PASSWORD");
    expect((await visitor.post("/password/reset", { token, password: NEW_PASSWORD })).status).toBe(200);
  });
});
