import { describe, expect, it } from "vitest";
import { balance, press, start, startOne } from "../../../test/wallet.js";
import { Browser, fillUp, saved, signUp } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import { WALLET_LIMITS } from "./wallet.limits.js";

describe("who may recharge what", () => {
  it("hides another customer's recharge", async () => {
    const { id } = await startOne();
    const { browser: stranger } = await signUp();
    expect((await stranger.read(`/wallet/recharges/${id}`)).body.code).toBe("NOT_FOUND");
    expect((await press(stranger, id)).body.code).toBe("NOT_FOUND");
    expect((await stranger.read("/wallet/recharges")).body.data).toEqual([]);
    expect((await stranger.read("/wallet/recharges/not-an-id")).body.code).toBe("NOT_FOUND");
  });

  it("asks for a login, and for a customer", async () => {
    expect((await new Browser().read("/wallet")).body.code).toBe("NOT_LOGGED_IN");
    const { browser, form } = await signUp();
    await prisma.user.update({ where: { phone: saved(form.phone) }, data: { role: "SUPER_ADMIN" } });
    expect((await browser.read("/wallet")).body.code).toBe("NOT_ALLOWED");
  });

  it("refuses amounts and methods we do not take", async () => {
    const { browser } = await signUp();
    for (const amount of [0, -500, 99, 100.5, 100_001, "500", null, 1e21]) expect((await start(browser, { amount })).body.code).toBe("VALIDATION_FAILED");
    for (const method of ["CASH", "", null]) expect((await start(browser, { method })).body.code).toBe("VALIDATION_FAILED");
    expect(await balance(browser)).toBe("0.00");
  });

  it("stops someone who starts recharge after recharge", async () => {
    const { browser } = await signUp();
    const me = (await browser.get("/me")).body.data;
    await fillUp(WALLET_LIMITS.startRecharge, me.business.id);
    expect((await start(browser)).body.code).toBe("TOO_MANY_TRIES");
  });

  it("shows the list in pages, newest first", async () => {
    const { browser, id } = await startOne();
    const { business } = (await browser.get("/me")).body.data;
    await prisma.recharge.createMany({
      data: Array.from({ length: 21 }, (_, n) => ({
        code: `${business.id.slice(-12)}-${n}`,
        businessId: business.id,
        amount: 100 + n,
        method: "NAGAD" as const,
        createdAt: new Date(Date.now() - (n + 1) * 60_000),
      })),
    });
    const first = (await browser.read("/wallet/recharges")).body;
    expect(first.meta).toMatchObject({ total: 22, totalPage: 2 });
    expect(first.data).toHaveLength(20);
    expect(first.data[0].id).toBe(id);
    expect((await browser.read("/wallet/recharges?page=2")).body.data).toHaveLength(2);
    expect((await browser.read("/wallet/recharges?page=-1")).body.data[0].id).toBe(id);
  });
});
