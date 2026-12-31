import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Browser, countSms, lastSms, newAdmin, newCustomer, newForm, PASSWORD, saved } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { makeAdmin, turnOffAdminApp } from "../auth/auth.admin.js";
import { AdminRoutes } from "./admin.route.js";

/** Every address of the admin area, read from the router itself, so a new one cannot be forgotten here */
const addresses = AdminRoutes.stack.flatMap(({ route }) => {
  if (!route) return [];
  const path = route.path.replace(":id", randomUUID()).replace(":kind", "SELFIE");
  const { method } = route.stack[0] ?? {};
  return [{ method, path: `/admin${path}` }];
});

async function ask(browser: Browser, { method, path }: (typeof addresses)[number]) {
  if (method === "get") return browser.read(path);
  return method === "put" ? browser.change(path, {}) : browser.write(path);
}

describe("the admin area", () => {
  it("is closed for strangers, customers, and admins without the authenticator app", async () => {
    const people = [
      { browser: new Browser(), code: "NOT_LOGGED_IN" },
      { browser: (await newCustomer()).browser, code: "NOT_ALLOWED" },
      { browser: (await newAdmin({ appOn: false })).browser, code: "APP_NEEDED" },
    ];
    expect(addresses.length).toBeGreaterThan(20);
    for (const { browser, code } of people) {
      const answers = await Promise.all(addresses.map((address) => ask(browser, address)));
      expect(answers.map(({ body }) => body.code)).toEqual(addresses.map(() => code));
    }
  });

  it("does not let an admin act as a customer", async () => {
    const { browser } = await newAdmin();
    expect((await browser.read("/campaigns")).status).toBe(403);
    expect((await browser.read("/wallet")).status).toBe(403);
  });
});

describe("making a Super Admin", () => {
  const formOf = () => {
    const { phone, email } = newForm();
    return { name: "Sadia Islam", phone: saved(phone), email, password: PASSWORD };
  };

  it("makes someone who can log in, but has to set up the app before anything else", async () => {
    const form = formOf();
    await makeAdmin(form);
    const browser = new Browser();
    expect((await browser.post("/login", { identifier: form.phone, password: PASSWORD })).body.data.step).toBe("code");
    const code = /\d{6}/.exec(lastSms(form.phone))?.[0];
    expect((await browser.post("/login/verify", { code, rememberDevice: true })).status).toBe(200);
    expect((await browser.get("/me")).body.data).toMatchObject({ role: "SUPER_ADMIN", appOn: false, business: null });
    expect((await browser.read("/admin/today")).body.code).toBe("APP_NEEDED");
    expect((await browser.write("/account/app", { password: PASSWORD })).status).toBe(200);
    // Never remembered, so the next login asks for a code again
    expect((await browser.post("/login", { identifier: form.phone, password: PASSWORD })).body.data).toMatchObject({ step: "code", everyTime: true });
  });

  it("gets back in after losing the phone and the backup codes, with a script on the server", async () => {
    const { browser, userId, phone } = await newAdmin();
    expect((await browser.read("/admin/today")).status).toBe(200);
    await turnOffAdminApp(phone);
    expect((await browser.get("/me")).status).toBe(401);
    expect((await new Browser().post("/login", { identifier: phone, password: PASSWORD })).body.data).toMatchObject({ step: "code", everyTime: true });
    expect(await prisma.activityLog.count({ where: { userId, action: "app.off" } })).toBe(1);
    await expect(turnOffAdminApp((await newCustomer()).phone)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses a weak password and a number that has an account, and changes nothing then", async () => {
    const form = formOf();
    await expect(makeAdmin({ ...form, password: "password-1234" })).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    const customer = await newCustomer();
    await expect(makeAdmin({ ...form, phone: customer.phone })).rejects.toMatchObject({ code: "PHONE_TAKEN" });
    expect(await prisma.user.findUniqueOrThrow({ where: { phone: customer.phone } })).toMatchObject({ role: "CUSTOMER" });
    await backgroundDone();
    expect(countSms(customer.phone)).toBe(0);
  });
});
