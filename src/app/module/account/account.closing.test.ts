import { describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { handIn } from "../../../test/kyc.js";
import { newSoftware } from "../../../test/software.js";
import { newVoice } from "../../../test/voice.js";
import { paidIn, start } from "../../../test/wallet.js";
import { Browser, lastSms, newAdmin, newCustomer, newForm, PASSWORD, signUp, signUpConfirmed, type Browser as Website } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { REOPEN_DAYS } from "./account.closing.js";
import { eraseClosed } from "./account.erase.js";

const DAY = 86_400_000;
const close = (browser: Website, password = PASSWORD) => browser.write("/account/close", { password });
const reasonable = { reason: "They asked by mail", password: PASSWORD };
const closedBefore = (businessId: string, days: number) =>
  prisma.business.update({ where: { id: businessId }, data: { closedAt: new Date(Date.now() - days * DAY) } });

describe("closing an account", () => {
  it("ends every login and key at once, and can be undone for a while", async () => {
    const [{ browser: admin }, { browser, businessId, phone, software }] = [await newAdmin(), await newSoftware("LIVE", { money: "0" })];
    expect((await close(browser, "not-the-password-9")).body.code).toBe("WRONG_PASSWORD");
    expect((await close(browser)).status).toBe(200);
    expect((await browser.read("/wallet")).body.code).toBe("NOT_LOGGED_IN");
    expect((await software.read("/balance")).status).toBe(403);
    const again = new Browser();
    expect((await again.post("/login", { identifier: phone.slice(3), password: PASSWORD })).status).toBeGreaterThanOrEqual(400);
    await backgroundDone();
    expect(lastSms(phone)).toContain(String(REOPEN_DAYS));

    const customer = `/admin/customers/${businessId}`;
    const found = async (tab: string) => ((await admin.read(`/admin/customers?tab=${tab}&find=${phone.slice(-8)}`)).body.data as unknown[]).length;
    expect([await found("closed"), await found("suspended")]).toEqual([1, 0]);
    expect((await admin.read(customer)).body.data).toMatchObject({ canReopen: true, erasedAt: null, closedAt: expect.any(String) });
    expect((await admin.write(`${customer}/allow`, { password: PASSWORD })).status).toBe(200);
    expect((await admin.read(customer)).body.data).toMatchObject({ closedAt: null, suspendedAt: null });
    expect((await software.read("/balance")).status).toBe(200);
  });

  it("waits until no money is left and nothing is under way", async () => {
    const [{ browser: admin }, { browser, businessId }] = [await newAdmin(), await newCustomer()];
    await paidIn(businessId, 500);
    expect((await close(browser)).body.code).toBe("MONEY_LEFT");
    await browser.write("/wallet/payouts", { amount: "500", password: PASSWORD });
    expect((await close(browser)).body.code).toBe("STILL_BUSY");
    await prisma.payout.updateMany({ where: { businessId }, data: { status: "SENT" } });
    await start(browser, { method: "BANK" });
    expect((await admin.write(`/admin/customers/${businessId}/close`, reasonable)).body.code).toBe("STILL_BUSY");
    await prisma.recharge.updateMany({ where: { businessId, status: "PENDING" }, data: { status: "CANCELLED" } });
    await prisma.campaign.create({ data: { businessId, name: "Eid", text: "Hi", status: "PAUSED", held: "5" } });
    expect((await close(browser)).body.code).toBe("STILL_BUSY");
    await prisma.campaign.updateMany({ where: { businessId }, data: { status: "DRAFT" } });
    expect((await admin.write(`/admin/customers/${businessId}/close`, reasonable)).status).toBe(200);
    expect((await admin.write(`/admin/customers/${businessId}/close`, reasonable)).body.code).toBe("ALREADY_DONE");
  });

  it("is no way around a suspension", async () => {
    const [{ browser: admin }, { browser, businessId }] = [await newAdmin(), await newCustomer()];
    const customer = `/admin/customers/${businessId}`;
    await close(browser);
    expect((await admin.write(`${customer}/suspend`, { reason: "Scam texts" })).status).toBe(200);
    expect((await admin.read(customer)).body.data).toMatchObject({ closedAt: null, suspendedAt: expect.any(String) });
    expect((await admin.write(`${customer}/close`, reasonable)).body.code).toBe("ALREADY_DONE");
    await eraseClosed();
    expect((await admin.read(customer)).body.data.erasedAt).toBeNull();
  });
});

describe("deleting what a closed account held", () => {
  it("leaves only the lines about money and the log, and frees the number", async () => {
    const [{ browser: admin }, form] = [await newAdmin(), newForm()];
    const { browser } = await signUpConfirmed(form);
    await handIn(browser);
    const { businessId, userId, user } = await prisma.businessMember.findFirstOrThrow({
      where: { user: { phone: `+88${form.phone}` } },
      include: { user: true },
    });
    await paidIn(businessId, 500);
    await prisma.$executeRaw`UPDATE businesses SET balance = 0 WHERE id = ${businessId}::uuid`;
    const { id: voiceId } = await newVoice(businessId);
    const list = await prisma.contactList.create({ data: { businessId, name: "Shops", people: { create: { phone: "+8801712345678" } } } });
    const campaign = await prisma.campaign.create({
      data: { businessId, listId: list.id, voiceId, name: "Eid", text: "Hi", status: "FINISHED", settledAt: new Date() },
    });
    const sms = { businessId, campaignId: campaign.id, phone: "+8801712345678", text: "Hi", parts: 1, price: "0.5", status: "SENT" as const };
    const { id: smsId } = await prisma.sms.create({ data: sms });
    await prisma.call.create({ data: { businessId, campaignId: campaign.id, smsId, voiceId, phone: sms.phone, price: "1", status: "ANSWERED" } });
    await prisma.areaOrder.create({
      data: { businessId, channel: "CALL", district: "NOAKHALI", places: "Sonaimuri", voiceId, people: 10, status: "DONE", note: "Shops" },
    });
    await prisma.stoppedNumber.create({ data: { businessId, phone: "+8801812345678" } });
    expect((await close(browser)).status).toBe(200);

    await closedBefore(businessId, REOPEN_DAYS - 1);
    await eraseClosed();
    expect(await prisma.sms.count({ where: { businessId } })).toBe(1);

    await closedBefore(businessId, REOPEN_DAYS + 1);
    expect((await admin.write(`/admin/customers/${businessId}/allow`, { password: PASSWORD })).body.code).toBe("ALREADY_DONE");
    await Promise.all([eraseClosed(), eraseClosed()]);
    const mine = { where: { businessId } };
    const gone = await Promise.all([
      prisma.sms.count(mine),
      prisma.call.count(mine),
      prisma.campaign.count(mine),
      prisma.contactList.count(mine),
      prisma.stoppedNumber.count(mine),
      prisma.voice.count(mine),
      prisma.kycCheck.count(mine),
      prisma.account.count({ where: { userId } }),
    ]);
    expect(gone).toEqual(gone.map(() => 0));
    expect(await prisma.areaOrder.findFirst(mine)).toMatchObject({ places: null, note: null, voiceId: null, people: 10 });
    expect(await prisma.walletEntry.count(mine)).toBe(1);
    expect(await prisma.activityLog.count({ where: { businessId, action: "account.erased" } })).toBe(1);
    expect(JSON.stringify(await prisma.user.findUnique({ where: { id: userId } }))).not.toContain(form.email);

    const customer = (await admin.read(`/admin/customers/${businessId}`)).body.data;
    expect(customer).toMatchObject({ canReopen: false, erasedAt: expect.any(String), owner: { name: user.name, phone: user.phone } });
    // The same person can start again with the same number
    await signUp(form);
  });

  it("does not touch an account that still has money, because a payment came late", async () => {
    const { browser, businessId } = await newCustomer();
    await prisma.stoppedNumber.create({ data: { businessId, phone: "+8801812345678" } });
    await close(browser);
    await closedBefore(businessId, REOPEN_DAYS + 1);
    const { browser: admin } = await newAdmin();
    const owed = async () => (await everyPage<{ id: string }>(admin, "/admin/customers?tab=owed")).some(({ id }) => id === businessId);
    expect(await owed()).toBe(false);
    await paidIn(businessId, 500);
    await eraseClosed();
    expect(await prisma.stoppedNumber.count({ where: { businessId } })).toBe(1);
    // A Super Admin sees it on the first page and sends it back
    expect(await owed()).toBe(true);
    expect((await admin.read("/admin/today")).body.data.waiting.owed).toBeGreaterThan(0);
    expect((await admin.write(`/admin/customers/${businessId}/payout`, { amount: "500", password: PASSWORD })).status).toBe(200);
    expect(await owed()).toBe(false);
  });
});
