import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { balance, start } from "../../../test/wallet.js";
import { type Browser, lastSms, newAdmin, newCustomer, PASSWORD } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";

const WRONG = "not-the-password-9";
const newReference = () => `TX-${randomUUID().slice(0, 13)}`;

const accept = (admin: Browser, id: string, bank: { amount: string; reference: string } | null, password = PASSWORD) =>
  admin.write(`/admin/recharges/${id}/accept`, { bank, password });

/** A customer who says they sent 500 taka by bank */
async function bankTransfer() {
  const customer = await newCustomer();
  const { id } = (await start(customer.browser, { method: "BANK" })).body.data as { id: string };
  return { ...customer, id };
}

/** bKash says that 10 taka were paid for a recharge of 500 */
async function wrongAmount() {
  const customer = await newCustomer();
  const { id } = (await start(customer.browser)).body.data as { id: string };
  await prisma.recharge.update({ where: { id }, data: { paidAmount: "10", supplierRef: `bkash:${id}` } });
  return { ...customer, id };
}

describe("a bank transfer", () => {
  it("adds what the bank says once, tells the customer and writes down who did it", async () => {
    const [{ browser: admin, userId }, { browser, businessId, phone, id }] = [await newAdmin(), await bankTransfer()];
    const reference = newReference();
    const answers = await Promise.all([1, 2, 3].map(() => accept(admin, id, { amount: "500", reference })));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["ALREADY_DONE", "ALREADY_DONE", undefined]);
    expect(await balance(browser)).toBe("500.00");
    await backgroundDone();
    expect(lastSms(phone)).toContain("500.00");
    const log = await prisma.activityLog.findMany({ where: { businessId, action: "recharge.accepted" } });
    expect(log).toMatchObject([{ userId, note: expect.stringContaining(reference.toLowerCase().replaceAll("-", "")) }]);
  });

  it("adds another amount when another one came, and the customer sees both", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await bankTransfer()];
    expect((await accept(admin, id, { amount: "450.50", reference: newReference() })).status).toBe(200);
    expect(await balance(browser)).toBe("450.50");
    expect((await browser.read(`/wallet/recharges/${id}`)).body.data).toMatchObject({ status: "PAID", amount: "500.00", paidAmount: "450.50" });
  });

  it("never counts one bank payment twice, however it is written", async () => {
    const [{ browser: admin }, first, second] = [await newAdmin(), await bankTransfer(), await bankTransfer()];
    const reference = newReference();
    expect((await accept(admin, first.id, { amount: "500", reference })).status).toBe(200);
    for (const same of [` ${reference.toLowerCase()} `, reference.replaceAll("-", " "), reference.replaceAll("-", "")])
      expect((await accept(admin, second.id, { amount: "500", reference: same })).body.code).toBe("PAYMENT_USED");
    expect(await balance(second.browser)).toBe("0.00");
  });

  it("needs the password, the bank's own number and a sensible amount", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await bankTransfer()];
    const bank = { amount: "500", reference: newReference() };
    expect((await accept(admin, id, bank, WRONG)).body.code).toBe("WRONG_PASSWORD");
    for (const odd of [
      null,
      { ...bank, amount: "0" },
      { ...bank, amount: "-5" },
      { ...bank, amount: "9000000" },
      { ...bank, reference: "" },
      { ...bank, reference: "- - -" },
    ])
      expect((await accept(admin, id, odd)).body.code).toBe("VALIDATION_FAILED");
    expect(await balance(browser)).toBe("0.00");
  });

  it("can be closed when nothing came, and only once", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await bankTransfer()];
    expect((await admin.write(`/admin/recharges/${id}/close`, { reason: "Nothing arrived" })).status).toBe(200);
    expect((await admin.write(`/admin/recharges/${id}/close`, { reason: "Nothing arrived" })).body.code).toBe("ALREADY_DONE");
    expect((await browser.read(`/wallet/recharges/${id}`)).body.data.status).toBe("CANCELLED");
  });

  it("can still be added when the money comes after it was closed, and once", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await bankTransfer()];
    await browser.write(`/wallet/recharges/${id}/cancel`);
    const answers = await Promise.all([1, 2].map(() => accept(admin, id, { amount: "500", reference: newReference() })));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["ALREADY_DONE", undefined]);
    expect(await balance(browser)).toBe("500.00");
  });
});

describe("a payment of another amount", () => {
  it("adds what the payment company said, whatever the admin types", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await wrongAmount()];
    expect((await accept(admin, id, { amount: "5000", reference: newReference() })).status).toBe(200);
    expect(await balance(browser)).toBe("10.00");
  });

  it("is in the list, and a normal recharge is not and cannot be accepted", async () => {
    const [{ browser: admin }, odd] = [await newAdmin(), await wrongAmount()];
    const normal = (await start(odd.browser)).body.data as { id: string };
    const ids = (await everyPage<{ id: string }>(admin, "/admin/recharges?tab=waiting")).map(({ id }) => id);
    expect(ids).toContain(odd.id);
    expect(ids).not.toContain(normal.id);
    expect((await admin.read("/admin/today")).body.data.waiting.recharges).toBeGreaterThan(0);
    expect((await accept(admin, normal.id, { amount: "500", reference: newReference() })).status).toBe(400);
    expect((await admin.write(`/admin/recharges/${normal.id}/close`, { reason: "Nothing arrived" })).body.code).toBe("ALREADY_DONE");
    expect(await balance(odd.browser)).toBe("0.00");
  });
});

describe("looking for a recharge", () => {
  it("finds it by our number, by the number of the payment, by name and by mobile number, whoever decided it", async () => {
    const [{ browser: admin }, { browser, phone, businessId }] = [await newAdmin(), await newCustomer()];
    const { id } = (await start(browser)).body.data as { id: string };
    const supplierRef = `bank:${randomUUID().slice(0, 8)}x9`;
    const name = `Shop ${randomUUID().slice(0, 8)}`;
    const { code } = await prisma.recharge.update({ where: { id }, data: { status: "PAID", supplierRef } });
    await prisma.business.update({ where: { id: businessId }, data: { name } });
    const find = async (text: string, tab = "all") =>
      ((await admin.read(`/admin/recharges?tab=${tab}&find=${encodeURIComponent(text)}`)).body.data as { id: string }[]).map((row) => row.id);
    const reference = supplierRef.slice(5).toUpperCase();
    for (const text of [code, code.toLowerCase(), reference, `${reference.slice(0, 4)}-${reference.slice(4)}`, name, phone])
      expect(await find(text)).toEqual([id]);
    // Nobody had to decide this one
    expect(await find(code, "done")).toEqual([]);
    expect(await find("%")).toEqual([]);
  });
});

describe("changing a balance by hand", () => {
  const form = () => ({ id: randomUUID(), way: "ADD", amount: "100", reason: "Our mistake last week", password: PASSWORD });
  const change = (admin: Browser, businessId: string, input: object) => admin.write(`/admin/customers/${businessId}/balance`, input);

  it("adds and takes, once for each form", async () => {
    const [{ browser: admin }, { browser, businessId }] = [await newAdmin(), await newCustomer()];
    const add = form();
    const answers = await Promise.all([change(admin, businessId, add), change(admin, businessId, add)]);
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1);
    expect(await balance(browser)).toBe("100.00");
    expect((await change(admin, businessId, { ...form(), way: "TAKE", amount: "30.25" })).status).toBe(200);
    expect(await balance(browser)).toBe("69.75");
    const [latest] = await prisma.activityLog.findMany({ where: { businessId, action: "balance.changed" }, orderBy: { createdAt: "desc" } });
    expect(latest?.note).toBe("-30.25: Our mistake last week");
  });

  it("takes no more than there is, adds no more than 10,000, and needs a reason and the password", async () => {
    const [{ browser: admin }, { browser, businessId }] = [await newAdmin(), await newCustomer()];
    const code = async (more: object) => (await change(admin, businessId, { ...form(), ...more })).body.code;
    expect(await code({ way: "TAKE" })).toBe("NOT_ENOUGH_BALANCE");
    expect(await code({ amount: "10000.01" })).toBe("VALIDATION_FAILED");
    expect(await code({ reason: " " })).toBe("VALIDATION_FAILED");
    expect(await code({ password: WRONG })).toBe("WRONG_PASSWORD");
    expect(await balance(browser)).toBe("0.00");
  });
});
