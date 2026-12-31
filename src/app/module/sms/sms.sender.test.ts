import { beforeEach, describe, expect, it } from "vitest";
import { handIn, newStarter } from "../../../test/kyc.js";
import { newSoftware } from "../../../test/software.js";
import { balance, giveMoney } from "../../../test/wallet.js";
import { type Browser, delivered, lastSms, newAdmin, newCustomer, PASSWORD } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";

const setSender = async (admin: Browser, id: string, senderName: string, password = PASSWORD) =>
  (await admin.change(`/admin/customers/${id}/sender`, { senderName, password })).body.code;
const senderOf = async (admin: Browser, id: string) => (await admin.read(`/admin/customers/${id}`)).body.data.sender;
const turnOn = (id: string, senderName: string | null) => prisma.business.update({ where: { id }, data: { senderName } });

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

describe("the name of a business in place of a number", () => {
  it("is turned on by a Super Admin, who sees which one the customer asked for", async () => {
    const [{ browser: admin }, { browser, businessId, phone }] = [await newAdmin(), await newStarter()];
    await handIn(browser);
    await handIn(browser, "PAPERS");
    await prisma.business.update({ where: { id: businessId }, data: { level: "FULL" } });
    expect(await senderOf(admin, businessId)).toEqual({ on: null, asked: "NUSRAT" });
    expect(await setSender(admin, businessId, "NUSRAT", "not-the-password-9")).toBe("WRONG_PASSWORD");
    for (const odd of ["নুসরাত", "AB", "TWELVELETTERS", "Tipun"]) expect(await setSender(admin, businessId, odd)).toBe("VALIDATION_FAILED");
    expect(await setSender(admin, businessId, "NUSRAT")).toBeUndefined();
    expect(await setSender(admin, businessId, "NUSRAT")).toBe("ALREADY_DONE");
    expect((await browser.get("/me")).body.data.business.senderName).toBe("NUSRAT");
    await backgroundDone();
    expect(lastSms(phone)).toBe(smsText.senderOn("bn", "NUSRAT"));
    expect(await prisma.activityLog.findFirst({ where: { businessId, action: "sender.changed" } })).toMatchObject({ note: "- > NUSRAT" });
    expect(await setSender(admin, businessId, "")).toBeUndefined();
    expect((await senderOf(admin, businessId)).on).toBeNull();
  });

  it("needs checked business papers, and only a Super Admin can set it", async () => {
    const [{ browser: admin }, { browser, businessId }] = [await newAdmin(), await newCustomer("OWN_BUSINESS", "VERIFIED")];
    expect(await setSender(admin, businessId, "NUSRAT")).toBe("KYC_NEEDED");
    expect(await setSender(browser, businessId, "NUSRAT")).toBe("NOT_ALLOWED");
  });

  it("is only for campaigns of the business it belongs to, as long as it is on", async () => {
    const { browser, businessId, phone } = await newCustomer();
    await giveMoney(businessId, "10");
    const list = await browser.write("/contacts/lists", { name: "Winter offer", people: [{ phone: "01711000001" }] });
    const form = { listId: list.body.data.id, text: "Your order is ready", startAt: null, asBrand: true };
    expect((await browser.write("/campaigns", form)).body.code).toBe("SENDER_NOT_ON");

    await turnOn(businessId, "NUSRAT");
    const { id, total } = (await browser.write("/campaigns", form)).body.data;
    expect(total).toBe("0.65");
    expect((await browser.write(`/campaigns/${id}/test`)).status).toBe(200);
    expect(delivered.mock.calls).toEqual([[phone, "Your order is ready", "NUSRAT"]]);
    expect(await balance(browser)).toBe("9.35");

    await turnOn(businessId, null);
    expect((await browser.write(`/campaigns/${id}/test`)).body.code).toBe("SENDER_NOT_ON");
    expect((await browser.write(`/campaigns/${id}/start`, { maxCost: total })).body.code).toBe("SENDER_NOT_ON");
    expect((await browser.change(`/campaigns/${id}`, { ...form, asBrand: false })).body.data.total).toBe("0.40");
  });

  it("can be asked for by software, with the exact name", async () => {
    const { software, businessId } = await newSoftware();
    const send = (sender: unknown, once = "") =>
      software.send("/sms", { to: "01712345678", text: "Your order is ready", sender }, once ? { "Idempotency-Key": once } : {});
    expect((await send("NUSRAT")).body).toMatchObject({ error: "sender_not_on" });
    await turnOn(businessId, "NUSRAT");
    expect((await send("BKASH")).body).toMatchObject({ error: "sender_not_on" });
    expect((await send(5)).status).toBe(422);
    expect((await send("NUSRAT", "order-7")).body).toMatchObject({ cost: "0.65" });
    expect((await send(null)).body).toMatchObject({ cost: "0.40" });
    // The same key for an SMS from the usual number is another request
    expect((await send(null, "order-7")).body).toMatchObject({ error: "once_key_reused" });
    await backgroundDone();
    expect(delivered.mock.calls.map(([, , sender]) => sender)).toEqual(["NUSRAT", null]);
  });
});
