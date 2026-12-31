import { beforeEach, describe, expect, it } from "vitest";
import { Software } from "../../../test/software.js";
import { giveMoney, start as startRecharge } from "../../../test/wallet.js";
import { type Browser, delivered, fillUp, lastSms, mailSent, newCustomer, smsSent } from "../../../test/website.js";
import type { KycFileKind, KycStep } from "../../../generated/prisma/client.js";
import { backgroundDone } from "../../lib/background.js";
import { removeExpired } from "../../lib/cleanup.js";
import { prisma } from "../../lib/prisma.js";
import type { Me } from "../auth/auth.interface.js";
import { DAILY_SMS } from "./kyc.level.js";
import { KYC_LIMITS } from "./kyc.limits.js";
import { KycReview } from "./kyc.review.js";

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("a photo of an NID".repeat(100))]);
const PDF = Buffer.from("%PDF-1.7 a trade license");
const visitor = { ip: "10.0.0.1", network: "10.0.0.1", userAgent: "admin", cookie: "" };
const person = { ownerName: "Nusrat Jahan", nid: "১৯৯০ 1234 567890123" };
const shop = { businessName: "Nusrat Fashion", senderName: "NUSRAT" };

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

const newStarter = () => newCustomer("OWN_BUSINESS", "STARTER");
const upload = (browser: Browser, step: KycStep, kind: KycFileKind, data = JPG) => browser.upload(`/kyc/${step}/files/${kind}`, data);
const view = async (browser: Browser) => (await browser.read("/kyc")).body.data;

async function handIn(browser: Browser, step: KycStep = "IDENTITY") {
  const kinds: KycFileKind[] = step === "IDENTITY" ? ["NID_FRONT", "NID_BACK", "SELFIE"] : ["TRADE_LICENSE", "TIN", "LETTER"];
  const saved = await Promise.all(kinds.map((kind) => upload(browser, step, kind)));
  expect(saved.map(({ status }) => status)).toEqual([200, 200, 200]);
  expect((await browser.write(`/kyc/${step}`, step === "IDENTITY" ? person : shop)).status).toBe(200);
}

/** Someone who works for us */
const newAdmin = async () => ({ id: (await newCustomer()).userId }) as Me;

async function decide(businessId: string, step: KycStep, reason: string | null = null, admin?: Me) {
  const { id, submittedAt } = await prisma.kycCheck.findUniqueOrThrow({ where: { businessId_step: { businessId, step } } });
  await KycReview.decide({ checkId: id, submittedAt: submittedAt ?? new Date(), reason }, admin ?? (await newAdmin()), visitor);
  await backgroundDone();
}

describe("handing in papers", () => {
  it("keeps the NID number and the files encrypted, and shows only the end of the number", async () => {
    const { browser, businessId } = await newStarter();
    expect(await view(browser)).toMatchObject({ IDENTITY: { status: "OPEN", files: [], details: null }, PAPERS: { status: "OPEN" } });
    await handIn(browser);
    const { IDENTITY } = await view(browser);
    expect(IDENTITY).toMatchObject({ status: "WAITING", reason: null, details: { ownerName: "Nusrat Jahan", nidEnding: "0123" } });
    expect(IDENTITY.files.sort()).toEqual(["NID_BACK", "NID_FRONT", "SELFIE"]);

    const check = await prisma.kycCheck.findFirstOrThrow({ where: { businessId }, include: { files: true } });
    expect(JSON.stringify({ ...check, files: [] })).not.toMatch(/Nusrat|0123"/);
    for (const { data } of check.files) expect(Buffer.from(data).includes("photo of an NID")).toBe(false);
    const admin = await newAdmin();
    expect(await KycReview.open(check.id, "SELFIE", admin, visitor)).toEqual({ type: "image/jpeg", data: JPG });
    expect(await prisma.activityLog.count({ where: { action: "kyc.opened", userId: admin.id, businessId } })).toBe(1);
  });

  it("looks at the file itself and not at what it calls itself", async () => {
    const { browser } = await newStarter();
    expect((await upload(browser, "IDENTITY", "NID_FRONT", Buffer.from("<script>alert(1)</script>"))).body.code).toBe("FILE_NOT_RIGHT");
    expect((await upload(browser, "IDENTITY", "SELFIE", PDF)).body.code).toBe("FILE_NOT_RIGHT");
    expect((await browser.upload("/kyc/IDENTITY/files/NID_FRONT", JPG, "text/html")).body.code).toBe("FILE_NOT_RIGHT");
    expect((await upload(browser, "IDENTITY", "NID_FRONT", Buffer.concat([JPG, Buffer.alloc(3_000_000)]))).status).toBe(400);
    expect((await upload(browser, "IDENTITY", "TRADE_LICENSE")).status).toBe(404);
    expect((await browser.upload("/kyc/OTHER/files/NID_FRONT", JPG)).status).toBe(400);
    expect((await upload(browser, "PAPERS", "TRADE_LICENSE", PDF)).status).toBe(200);
    expect((await view(browser)).IDENTITY.files).toEqual([]);
  });

  it("asks for every paper, a real NID number and a confirmed email", async () => {
    const { browser, userId } = await newStarter();
    expect((await browser.write("/kyc/IDENTITY", person)).body.code).toBe("FILES_MISSING");
    await upload(browser, "IDENTITY", "NID_FRONT");
    expect((await browser.write("/kyc/IDENTITY", person)).body.code).toBe("FILES_MISSING");
    await Promise.all([upload(browser, "IDENTITY", "NID_BACK"), upload(browser, "IDENTITY", "SELFIE")]);
    for (const nid of ["", "123", "12345678901", "abcdefghij"])
      expect((await browser.write("/kyc/IDENTITY", { ...person, nid })).body.errorSource).toMatchObject([{ path: "nid" }]);
    await prisma.user.update({ where: { id: userId }, data: { emailVerified: false } });
    expect((await browser.write("/kyc/IDENTITY", person)).body.code).toBe("EMAIL_NOT_CONFIRMED");
    expect((await view(browser)).IDENTITY.status).toBe("OPEN");
  });

  it("takes only names phones can show, and never ours", async () => {
    const { browser } = await newStarter();
    await handIn(browser);
    for (const senderName of ["NU", "NUSRAT FASHION", "নুসরাত", "01712345678", "Tipun"])
      expect((await browser.write("/kyc/PAPERS", { ...shop, senderName })).body.errorSource).toMatchObject([{ path: "senderName" }]);
    await Promise.all((["TRADE_LICENSE", "TIN", "LETTER"] as const).map((kind) => upload(browser, "PAPERS", kind, PDF)));
    expect((await browser.write("/kyc/PAPERS", { ...shop, senderName: "" })).status).toBe(200);
    expect((await view(browser)).PAPERS.details).toEqual({ businessName: "Nusrat Fashion", senderName: null });
  });

  it("cannot be changed while we look at it, unless the customer takes it back", async () => {
    const { browser } = await newStarter();
    expect((await browser.write("/kyc/IDENTITY/back")).body.code).toBe("KYC_CLOSED");
    await handIn(browser);
    expect((await upload(browser, "IDENTITY", "SELFIE")).body.code).toBe("KYC_CLOSED");
    expect((await browser.write("/kyc/IDENTITY", person)).body.code).toBe("KYC_CLOSED");
    expect((await browser.write("/kyc/IDENTITY/back")).status).toBe(200);
    expect((await upload(browser, "IDENTITY", "SELFIE")).status).toBe(200);
    expect((await browser.write("/kyc/IDENTITY", person)).status).toBe(200);
  });

  it("wants the NID before the business papers", async () => {
    const { browser } = await newStarter();
    await Promise.all((["TRADE_LICENSE", "TIN", "LETTER"] as const).map((kind) => upload(browser, "PAPERS", kind)));
    expect((await browser.write("/kyc/PAPERS", shop)).body.code).toBe("KYC_NEEDED");
  });

  it("belongs to one customer, and cannot fill our database", async () => {
    const [one, two] = [await newStarter(), await newStarter()];
    await handIn(one.browser);
    expect((await view(two.browser)).IDENTITY).toMatchObject({ status: "OPEN", files: [], details: null });
    await fillUp(KYC_LIMITS.upload, two.businessId);
    expect((await upload(two.browser, "IDENTITY", "SELFIE")).status).toBe(429);
  });

  it("forgets papers nobody handed in for 90 days", async () => {
    const [left, waiting] = [await newStarter(), await newStarter()];
    await upload(left.browser, "IDENTITY", "SELFIE");
    await handIn(waiting.browser);
    const old = { updatedAt: new Date(Date.now() - 91 * 86_400_000) };
    await prisma.kycCheck.updateMany({ where: { businessId: { in: [left.businessId, waiting.businessId] } }, data: old });
    await removeExpired();
    expect(await prisma.kycCheck.count({ where: { businessId: left.businessId } })).toBe(0);
    expect(await prisma.kycCheck.count({ where: { businessId: waiting.businessId } })).toBe(1);
  });
});

describe("our decision", () => {
  it("opens more with every step, and tells the customer", async () => {
    const { browser, businessId, phone } = await newStarter();
    const level = async () => (await browser.get("/me")).body.data.business.level;
    await handIn(browser);
    await handIn(browser, "PAPERS");
    expect(await level()).toBe("STARTER");
    await expect(decide(businessId, "PAPERS")).rejects.toMatchObject({ code: "KYC_NEEDED" });
    expect((await view(browser)).PAPERS.status).toBe("WAITING");
    await decide(businessId, "IDENTITY");
    expect(await level()).toBe("VERIFIED");
    expect(lastSms(phone)).toMatch(/কাগজ ঠিক আছে/);
    await decide(businessId, "PAPERS");
    expect(await level()).toBe("FULL");
    expect((await browser.write("/kyc/IDENTITY/back")).body.code).toBe("KYC_CLOSED");
    expect((await upload(browser, "IDENTITY", "SELFIE")).body.code).toBe("KYC_CLOSED");
  });

  it("can send papers back with a reason, and the customer hands them in again", async () => {
    const { browser, businessId, phone, userId } = await newStarter();
    await handIn(browser);
    await decide(businessId, "IDENTITY", "ছবিটা ঝাপসা।");
    expect((await view(browser)).IDENTITY).toMatchObject({ status: "SENT_BACK", reason: "ছবিটা ঝাপসা।" });
    expect(lastSms(phone)).toContain("ছবিটা ঝাপসা।");
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(mailSent.mock.calls.filter(([{ to, text }]) => to === email && text.includes("ছবিটা ঝাপসা।"))).toHaveLength(1);
    expect((await upload(browser, "IDENTITY", "NID_FRONT")).status).toBe(200);
    expect((await browser.write("/kyc/IDENTITY", person)).status).toBe(200);
    expect((await view(browser)).IDENTITY).toMatchObject({ status: "WAITING", reason: null });
  });

  it("counts once, and only for what the admin really saw", async () => {
    const { browser, businessId, phone } = await newStarter();
    await handIn(browser);
    const seen = await prisma.kycCheck.findFirstOrThrow({ where: { businessId } });
    await browser.write("/kyc/IDENTITY/back");
    await browser.write("/kyc/IDENTITY", person);
    const old = { checkId: seen.id, submittedAt: seen.submittedAt ?? new Date(0), reason: null };
    await expect(KycReview.decide(old, await newAdmin(), visitor)).rejects.toMatchObject({ code: "KYC_CLOSED" });
    smsSent.mockClear();
    const answers = await Promise.allSettled([decide(businessId, "IDENTITY"), decide(businessId, "IDENTITY", "Blurry")]);
    expect(answers.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(smsSent.mock.calls.filter(([to]) => to === phone)).toHaveLength(1);
  });
});

describe("before the NID is checked", () => {
  it("there is no recharge and no live key", async () => {
    const { browser } = await newStarter();
    expect((await startRecharge(browser)).body.code).toBe("KYC_NEEDED");
    const key = { name: "Shop", allowedIps: ["127.0.0.1"], dailyLimit: 300 };
    expect((await browser.write("/api-keys", { ...key, kind: "LIVE" })).body.code).toBe("KYC_NEEDED");
    const test = new Software((await browser.write("/api-keys", { ...key, kind: "TEST" })).body.data.key);
    expect((await test.send("/sms", { to: "01712345678", text: "Hello" })).status).toBe(201);
  });

  it("a live key stops as soon as the level is taken away", async () => {
    const { browser, businessId } = await newCustomer();
    const made = await browser.write("/api-keys", { name: "Shop", kind: "LIVE", allowedIps: ["127.0.0.1"], dailyLimit: 300 });
    const live = new Software(made.body.data.key);
    expect((await live.read("/balance")).status).toBe(200);
    await prisma.business.update({ where: { id: businessId }, data: { level: "STARTER" } });
    const { status, body } = await live.read("/balance");
    expect([status, body.error]).toEqual([403, "kyc_needed"]);
  });

  it("no campaign goes out", async () => {
    const { browser, businessId } = await newStarter();
    await giveMoney(businessId, "100");
    const listId = (await browser.write("/contacts/lists", { name: "Orders", people: [{ phone: "01711000001", name: "" }] })).body.data.id;
    const { data } = (await browser.write("/campaigns", { name: "Orders", listId, text: "Hello", startAt: null })).body;
    expect((await browser.write(`/campaigns/${data.id}/start`, { maxCost: data.total })).body.code).toBe("KYC_NEEDED");
    expect((await browser.write(`/campaigns/${data.id}/test`)).body.code).toBe("KYC_NEEDED");
    expect((await browser.read("/wallet")).body.data.balance).toBe("100.00");
  });
});

describe("before the business papers are checked", () => {
  /** A customer who has sent this many parts today */
  async function sentToday(parts: number) {
    const customer = await newCustomer("SOFTWARE_COMPANY", "VERIFIED");
    await giveMoney(customer.businessId, "100");
    const row = { businessId: customer.businessId, phone: "+8801711000001", text: "Hello", price: "0.40" };
    await prisma.sms.create({ data: { ...row, parts, status: "SENT" } });
    // None of these count
    await prisma.sms.createMany({
      data: [
        { ...row, parts: 500, status: "REFUSED" },
        { ...row, parts: 500, status: "SENT", isTest: true },
        { ...row, parts: 500, status: "SENT", createdAt: new Date(Date.now() - 86_400_000) },
      ],
    });
    const made = await customer.browser.write("/api-keys", { name: "Shop", kind: "LIVE", allowedIps: ["127.0.0.1"], dailyLimit: 300 });
    return { ...customer, software: new Software(made.body.data.key) };
  }

  it("a day has 1,000 SMS, however many requests come at once", async () => {
    const { software, businessId, browser } = await sentToday(DAILY_SMS - 3);
    const answers = await Promise.all(Array.from({ length: 8 }, () => software.send("/sms", { to: "01712345678", text: "Hello" })));
    expect(answers.filter(({ status }) => status === 201)).toHaveLength(3);
    expect(answers.find(({ status }) => status !== 201)?.body.error).toBe("sms_limit");
    expect((await software.send("/otp", { to: "01712345678" })).body.error).toBe("sms_limit");
    expect((await browser.read("/wallet")).body.data.balance).toBe("98.80");
    await prisma.business.update({ where: { id: businessId }, data: { level: "FULL" } });
    expect((await software.send("/sms", { to: "01712345678", text: "Hello" })).status).toBe(201);
    await backgroundDone();
  });

  it("a campaign counts too, and takes nothing when it does not fit", async () => {
    const { browser } = await sentToday(DAILY_SMS - 1);
    const people = [1, 2].map((n) => ({ phone: `0171100000${n}`, name: "" }));
    const listId = (await browser.write("/contacts/lists", { name: "Orders", people })).body.data.id;
    const { data } = (await browser.write("/campaigns", { name: "Orders", listId, text: "Hello", startAt: null })).body;
    expect((await browser.write(`/campaigns/${data.id}/start`, { maxCost: data.total })).body.code).toBe("SMS_LIMIT");
    expect((await browser.read("/wallet")).body.data.balance).toBe("100.00");
    expect((await browser.read(`/campaigns/${data.id}`)).body.data).toMatchObject({ state: "DRAFT" });
  });
});
