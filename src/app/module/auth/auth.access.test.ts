import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../../../app.js";
import { env } from "../../../config/env.js";
import { Browser, logIn, PASSWORD, saved, signUp } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";

const login = (browser: Browser, identifier: string, password = PASSWORD) => browser.post("/login", { identifier, password });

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
    await prisma.user.update({ where: { phone: saved(form.phone) }, data: { status: "SUSPENDED" } });
    expect((await browser.get("/me")).status).toBe(401);
    expect((await login(new Browser(), form.phone)).body.code).toBe("ACCOUNT_SUSPENDED");
    expect((await login(new Browser(), form.phone, "not-the-password-9")).body.code).toBe("WRONG_LOGIN");
  });

  it("hides the cookies from scripts on the page", async () => {
    const { form } = await signUp();
    const first = await login(new Browser(), form.phone);
    const { response: second } = await logIn(form.phone, true);
    const cookies = [first, second].flatMap((response) => response.headers["set-cookie"] as unknown as string[]);
    for (const name of ["two_factor", "session_token", "trust_device"]) expect(cookies.some((cookie) => cookie.startsWith(`tipun.${name}=`))).toBe(true);
    for (const cookie of cookies) expect(cookie).toMatch(/HttpOnly/i);
    for (const cookie of cookies) expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("sends the cookies over https only in production", async () => {
    vi.resetModules();
    vi.doMock("../../../config/env.js", () => ({ env: { ...env, NODE_ENV: "production", WEB_URL: "https://tipun.example" } }));
    const { auth } = await import("../../lib/auth.js");
    const { sessionToken } = (await auth.$context).authCookies;
    vi.doUnmock("../../../config/env.js");
    expect(sessionToken.name).toBe("__Secure-tipun.session_token");
    expect(sessionToken.attributes).toMatchObject({ secure: true, httpOnly: true, sameSite: "lax" });
  });
});

describe("who may call", () => {
  it("answers only our website", async () => {
    const body = { identifier: "01712345678", password: PASSWORD };
    expect((await request(app).post("/api/v1/auth/login").send(body)).body.code).toBe("WEBSITE_ONLY");
    expect((await request(app).post("/api/v1/auth/login").set("x-web-key", "wrong").send(body)).body.code).toBe("WEBSITE_ONLY");
  });

  it("does not open Better Auth's own addresses", async () => {
    for (const path of ["/api/auth/sign-in/email", "/api/auth/sign-up/email", "/api/auth/two-factor/disable"])
      expect((await request(app).post(path).send({})).status).toBe(404);
    for (const path of ["/sign-up/email", "/sign-in/email", "/two-factor/disable", "/update-user"])
      expect((await new Browser().post(path, {})).status).toBe(404);
  });

  it("hides what went wrong inside", async () => {
    const broken = await request(app).post("/api/v1/auth/login").set("Content-Type", "application/json").send("{ not json");
    expect(broken.body).toMatchObject({ success: false, code: "BAD_REQUEST" });
    expect(JSON.stringify(broken.body)).not.toContain("JSON at position");
  });

  it("refuses characters the database cannot hold", async () => {
    expect((await login(new Browser(), "017\u0000")).status).toBe(400);
    expect((await new Browser().post("/password/reset", { token: "abcdefghij\u0000", password: PASSWORD })).status).toBe(400);
  });
});
