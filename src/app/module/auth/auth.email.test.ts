import { describe, expect, it } from "vitest";
import { Browser, lastToken, mailSent, newForm, PASSWORD, signUp, signUpConfirmed } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";

const confirm = (token: string | null) => new Browser().post("/email/confirm", { token });
const loginStep = async (identifier: string) => (await new Browser().post("/login", { identifier, password: PASSWORD })).body;

describe("confirming an email", () => {
  it("makes the email work for login and password links, and not before", async () => {
    const { browser, form } = await signUp();
    expect((await loginStep(form.email)).code).toBe("WRONG_LOGIN");
    await new Browser().post("/password/forgot", { email: form.email });
    expect(lastToken(form.email, "reset-password")).toBeNull();

    expect((await confirm(lastToken(form.email, "confirm-email"))).status).toBe(200);
    expect((await browser.get("/me")).body.data).toMatchObject({ email: form.email, emailVerified: true });
    expect((await loginStep(form.email)).data.step).toBe("code");
  });

  it("does not hand an address to someone who only typed it", async () => {
    const victim = newForm();
    await signUp({ ...newForm(), email: victim.email });
    await signUpConfirmed(victim);
    expect((await loginStep(victim.email)).data.phone).toContain(victim.phone.slice(-3));
  });

  it("tells the owner of the mailbox when the address already has an account", async () => {
    const { form } = await signUpConfirmed();
    await signUp({ ...newForm(), email: form.email });
    expect((await confirm(lastToken(form.email, "confirm-email"))).body.code).toBe("EMAIL_TAKEN");
    expect(await prisma.user.count({ where: { email: form.email } })).toBe(1);
  });

  it("uses a link once, refuses a made-up or old one, and keeps only its hash", async () => {
    const { form } = await signUp();
    const token = lastToken(form.email, "confirm-email");
    expect(await prisma.verification.count({ where: { identifier: { contains: token ?? "" } } })).toBe(0);
    expect((await confirm(token)).status).toBe(200);
    expect((await confirm(token)).body.code).toBe("LINK_EXPIRED");
    expect((await confirm("made-up-token-123")).body.code).toBe("LINK_EXPIRED");

    const { form: late } = await signUp();
    await prisma.verification.updateMany({ where: { value: { contains: late.email } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await confirm(lastToken(late.email, "confirm-email"))).body.code).toBe("LINK_EXPIRED");
  });

  it("sends the mail again to the logged-in person only, five times a day", async () => {
    const { browser, form } = await signUp();
    const mails = () => mailSent.mock.calls.filter(([message]) => message.to === form.email).length;
    expect((await new Browser().post("/email/resend")).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await browser.post("/email/resend")).status).toBe(200);
    expect((await browser.post("/email/resend")).body.code).toBe("TOO_MANY_TRIES");
    expect(mails()).toBe(6);
  });

  it("keeps the account when the first mail fails", async () => {
    mailSent.mockRejectedValueOnce(new Error("mail server is down"));
    const { browser } = await signUp();
    expect((await browser.get("/me")).status).toBe(200);
  });
});
