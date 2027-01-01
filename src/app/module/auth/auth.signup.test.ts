import { randomInt } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Browser, countSms, fillUp, lastCode, lastSms, newForm, saved, signUp, signUpConfirmed, wrongCode } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import { LIMITS } from "./auth.limits.js";

const start = async (form = newForm(), browser = new Browser()) => {
  const response = await browser.post("/signup", form);
  return { browser, form, response, signupId: response.body.data?.signupId as string };
};

describe("sign up", () => {
  it("makes the login, the business and the link between them, and logs in", async () => {
    const { browser, form } = await signUp();
    const me = await browser.get("/me");
    expect(me.body.data).toMatchObject({
      email: form.email,
      emailVerified: false,
      phone: saved(form.phone),
      role: "CUSTOMER",
      language: "en",
      business: { name: "Nusrat Fashion", kind: "OWN_BUSINESS", role: "OWNER" },
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { phone: saved(form.phone) }, include: { activity: true, accounts: true } });
    expect(user.activity.map((entry) => entry.action)).toEqual(["account.created"]);
    expect(user.accounts[0]?.password).not.toContain(form.password);
  });

  it("makes nothing before the code is right", async () => {
    const { browser, form, signupId } = await start();
    const response = await browser.post("/signup/verify", { signupId, code: wrongCode(lastCode(saved(form.phone))) });
    expect(response.body.code).toBe("WRONG_CODE");
    expect(await prisma.user.count({ where: { phone: saved(form.phone) } })).toBe(0);
    expect((await browser.get("/me")).status).toBe(401);
  });

  it("stops after five wrong codes, also when they come at the same moment", async () => {
    const { browser, form, signupId } = await start();
    const code = lastCode(saved(form.phone));
    const guesses = await Promise.all(Array.from({ length: 9 }, () => browser.post("/signup/verify", { signupId, code: wrongCode(code) })));
    expect(guesses.filter((guess) => guess.body.code === "WRONG_CODE")).toHaveLength(5);
    expect((await browser.post("/signup/verify", { signupId, code })).body.code).toBe("CODE_EXPIRED");
  });

  it("uses a code once, even when it is sent twice at the same moment", async () => {
    const { browser, form, signupId } = await start();
    const code = lastCode(saved(form.phone));
    const both = await Promise.all([browser.post("/signup/verify", { signupId, code }), browser.post("/signup/verify", { signupId, code })]);
    expect(both.filter((response) => response.status === 200)).toHaveLength(1);
    expect(await prisma.user.count({ where: { phone: saved(form.phone) } })).toBe(1);
  });

  it("replaces the old code when a new one is asked for", async () => {
    const { browser, form, signupId } = await start();
    const first = lastCode(saved(form.phone));
    expect((await browser.post("/signup/resend", { signupId })).status).toBe(200);
    const second = lastCode(saved(form.phone));
    if (first !== second) expect((await browser.post("/signup/verify", { signupId, code: first })).body.code).toBe("WRONG_CODE");
    expect((await browser.post("/signup/verify", { signupId, code: second })).status).toBe(200);
  });

  it("refuses an old code", async () => {
    const { browser, form, signupId } = await start();
    await prisma.signupRequest.update({ where: { id: signupId }, data: { codeExpiresAt: new Date(Date.now() - 1000) } });
    expect((await browser.post("/signup/verify", { signupId, code: lastCode(saved(form.phone)) })).body.code).toBe("CODE_EXPIRED");
  });

  it("answers the same for a number that already has an account, and tells only its owner", async () => {
    const { form } = await signUp();
    const fresh = await start();
    const known = await start({ ...newForm(), phone: form.phone });
    expect(known.response.status).toBe(fresh.response.status);
    expect(Object.keys(known.response.body.data)).toEqual(Object.keys(fresh.response.body.data));
    expect(lastSms(saved(form.phone))).toContain("already has a Tipun account");
    expect((await known.browser.post("/signup/verify", { signupId: known.signupId, code: "123456" })).body.code).toBe("WRONG_CODE");
  });

  it("never says that an email is taken, not even after the phone is proven", async () => {
    const { form } = await signUpConfirmed();
    const { browser } = await signUp({ ...newForm(), email: form.email.toUpperCase() });
    expect((await browser.get("/me")).body.data).toMatchObject({ email: form.email, emailVerified: false });
  });

  it("sends one person at most three codes in 15 minutes", async () => {
    const form = newForm();
    const browser = new Browser();
    for (let i = 0; i < 3; i++) expect((await start(form, browser)).response.status).toBe(201);
    const fourth = await start(form, browser);
    expect(fourth.response.body.code).toBe("TOO_MANY_TRIES");
    expect(Number(fourth.response.headers["retry-after"])).toBeGreaterThan(0);
    expect(countSms(saved(form.phone))).toBe(3);
  });

  it("counts new codes against the network that asks, whatever number they are for", async () => {
    const browser = new Browser();
    const { signupId } = await start(newForm(), browser);
    for (let i = 0; i < 2; i++) expect((await browser.post("/signup/resend", { signupId })).status).toBe(200);
    for (let i = 0; i < 7; i++) expect((await start(newForm(), browser)).response.status).toBe(201);
    expect((await start(newForm(), browser)).response.body.code).toBe("TOO_MANY_TRIES");
  });

  it("counts a whole IPv6 network as one visitor", async () => {
    const network = `2001:db8:${randomInt(65536).toString(16)}:${randomInt(65536).toString(16)}`;
    const answers = [];
    for (let i = 1; i <= 11; i++) answers.push((await start(newForm(), new Browser(`${network}::${i.toString(16)}`))).response.status);
    expect(answers).toEqual([...Array<number>(10).fill(201), 429]);
  });

  it("does not let a stranger use up someone else's codes from another network", async () => {
    const form = newForm();
    const stranger = new Browser();
    for (let i = 0; i < 4; i++) await start(form, stranger);
    expect((await start(form)).response.status).toBe(201);
  });

  it("sends one network only so many codes in a day", async () => {
    const visitor = new Browser();
    await fillUp(LIMITS.signupSmsByIpPerDay, visitor.ip);
    expect((await start(newForm(), visitor)).response.status).toBe(429);
    expect((await start()).response.status).toBe(201);
  });

  it("stops when all strangers together have had enough SMS", async () => {
    await prisma.throttle.deleteMany({ where: { key: { startsWith: "test:" } } });
    const limit = { ...LIMITS.strangerSmsPerHour, name: `test:${randomInt(1e9)}`, max: 1 };
    await countTry(limit, "all");
    await expect(countTry(limit, "all")).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it.each([
    ["a landline", { phone: "029876543" }],
    ["a broken email", { email: "shop@" }],
    ["a short password", { password: "short-one" }],
    ["terms not accepted", { acceptedTerms: false }],
    ["code in the name", { businessName: "<script>" }],
  ])("refuses %s", async (_what, change) => {
    const { response } = await start({ ...newForm(), ...change } as ReturnType<typeof newForm>);
    expect(response.status).toBe(400);
    expect(response.body.errorSource[0].path).toBe(Object.keys(change)[0]);
  });

  it("refuses a password that is easy to guess", async () => {
    expect((await start({ ...newForm(), password: "password1234" })).response.body.code).toBe("WEAK_PASSWORD");
  });

  it("never lets the form pick a role", async () => {
    const { form } = await signUp({ ...newForm(), role: "SUPER_ADMIN" } as ReturnType<typeof newForm>);
    expect((await prisma.user.findUniqueOrThrow({ where: { phone: saved(form.phone) } })).role).toBe("CUSTOMER");
  });
});
