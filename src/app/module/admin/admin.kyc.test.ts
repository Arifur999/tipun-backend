import { randomInt } from "node:crypto";
import { describe, expect, it } from "vitest";
import { handIn, JPG, newStarter } from "../../../test/kyc.js";
import { fillUp, lastSms, newAdmin, PASSWORD, type Browser } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import type { CheckDetail } from "../kyc/kyc.interface.js";
import { KYC_LIMITS } from "../kyc/kyc.limits.js";

const newNid = () => String(randomInt(1_000_000_000, 9_999_999_999));

/** A customer whose NID waits for us */
async function waiting(nid = newNid()) {
  const customer = await newStarter();
  await handIn(customer.browser, "IDENTITY", nid);
  const { id } = await prisma.kycCheck.findFirstOrThrow({ where: { businessId: customer.businessId, step: "IDENTITY" } });
  return { ...customer, id, nid };
}

const look = async (admin: Browser, id: string) => (await admin.read(`/admin/kyc/${id}`)).body.data as CheckDetail;
const approve = (admin: Browser, id: string, submittedAt: unknown, password?: string) => admin.write(`/admin/kyc/${id}/approve`, { submittedAt, password });
const sendBack = (admin: Browser, id: string, submittedAt: unknown, reason: string) => admin.write(`/admin/kyc/${id}/send-back`, { submittedAt, reason });

describe("checking papers", () => {
  it("shows what was typed with the number masked, and writes down who saw the rest", async () => {
    const [{ browser: admin, userId }, { businessId, id, nid }] = [await newAdmin(), await waiting()];
    const check = await look(admin, id);
    expect(check).toMatchObject({
      status: "WAITING",
      business: { id: businessId, level: "STARTER" },
      person: { ownerName: "Nusrat Jahan", nidEnding: nid.slice(-4), nidLength: 10 },
      sameNid: [],
    });
    expect(check.files.map(({ kind }) => kind).sort()).toEqual(["NID_BACK", "NID_FRONT", "SELFIE"]);
    expect(JSON.stringify(check)).not.toContain(nid);
    const seen = () => prisma.activityLog.findMany({ where: { businessId, userId }, orderBy: { id: "asc" }, select: { action: true, note: true } });
    expect(await seen()).toEqual([]);

    expect((await admin.write(`/admin/kyc/${id}/nid`)).body.data).toEqual({ nid });
    const paper = await admin.read(`/admin/kyc/${id}/files/SELFIE`);
    expect(paper.body).toEqual(JPG);
    expect(paper.headers).toMatchObject({ "content-type": "image/jpeg", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    expect(await seen()).toEqual([
      { action: "kyc.nid_seen", note: null },
      { action: "kyc.opened", note: "SELFIE" },
    ]);
  });

  it("has no NID number to show for business papers, and then writes nothing down", async () => {
    const [{ browser: admin, userId }, { businessId, id }] = [await newAdmin(), await waiting()];
    await prisma.kycCheck.update({ where: { id }, data: { step: "PAPERS" } });
    expect((await admin.write(`/admin/kyc/${id}/nid`)).body.code).toBe("NOT_FOUND");
    expect(await prisma.activityLog.count({ where: { businessId, userId } })).toBe(0);
  });

  it("does not show the customer that we looked", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await waiting()];
    await admin.write(`/admin/kyc/${id}/nid`);
    await admin.read(`/admin/kyc/${id}/files/SELFIE`);
    const actions = ((await browser.read("/safety/activity")).body.data as { action: string }[]).map(({ action }) => action);
    expect(actions).toEqual(["kyc.submitted"]);
  });

  it("approves only the papers the admin saw, and only once", async () => {
    const [{ browser: admin }, { browser, id, phone }] = [await newAdmin(), await waiting()];
    const { submittedAt } = await look(admin, id);
    expect((await approve(admin, id, "2020-01-01T00:00:00.000Z", PASSWORD)).body.code).toBe("KYC_CLOSED");
    expect((await approve(admin, id, submittedAt, PASSWORD)).status).toBe(200);
    expect((await sendBack(admin, id, submittedAt, "Too late")).body.code).toBe("KYC_CLOSED");
    expect((await browser.get("/me")).body.data.business.level).toBe("VERIFIED");
    await backgroundDone();
    expect(lastSms(phone)).toMatch(/কাগজ ঠিক আছে/);
    expect(await look(admin, id)).toMatchObject({ status: "APPROVED", decidedBy: "Sadia" });
  });

  it("approves only with the password, and a reason in its place opens nothing", async () => {
    const [{ browser: admin }, { browser, id, businessId }] = [await newAdmin(), await waiting()];
    const { submittedAt } = await look(admin, id);
    expect((await approve(admin, id, submittedAt)).body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect((await approve(admin, id, submittedAt, "not-the-password-9")).body.code).toBe("WRONG_PASSWORD");
    expect((await admin.write(`/admin/kyc/${id}/send-back`, { submittedAt, reason: null })).body.code).toBe("VALIDATION_FAILED");
    expect((await browser.get("/me")).body.data.business.level).toBe("STARTER");
    expect(await look(admin, id)).toMatchObject({ status: "WAITING" });
    expect(await prisma.activityLog.count({ where: { businessId, action: "kyc.approved" } })).toBe(0);
  });

  it("sends papers back with a reason in one line", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await waiting()];
    const { submittedAt } = await look(admin, id);
    for (const odd of ["", "a".repeat(201), "two\nlines"]) expect((await sendBack(admin, id, submittedAt, odd)).body.code).toBe("VALIDATION_FAILED");
    expect((await sendBack(admin, id, submittedAt, "The photo is blurry")).status).toBe(200);
    expect((await browser.read("/kyc")).body.data.IDENTITY).toMatchObject({ status: "SENT_BACK", reason: "The photo is blurry" });
  });

  it("keeps papers closed that the customer took back", async () => {
    const [{ browser: admin }, { browser, id }] = [await newAdmin(), await waiting()];
    await browser.write("/kyc/IDENTITY/back");
    for (const path of ["", "/files/SELFIE"]) expect((await admin.read(`/admin/kyc/${id}${path}`)).body.code).toBe("NOT_FOUND");
    expect((await admin.write(`/admin/kyc/${id}/nid`)).body.code).toBe("NOT_FOUND");
    expect((await admin.read(`/admin/kyc/${id}/files/PASSPORT`)).body.code).toBe("NOT_FOUND");
  });

  it("shows other customers with the same NID", async () => {
    const first = await waiting();
    const [{ browser: admin }, second] = [await newAdmin(), await waiting(first.nid)];
    expect((await look(admin, second.id)).sameNid).toMatchObject([{ id: first.businessId, suspendedAt: null }]);
  });

  it("stops someone who opens paper after paper", async () => {
    const [{ browser: admin, userId }, { id }] = [await newAdmin(), await waiting()];
    await fillUp(KYC_LIMITS.look, userId);
    expect((await admin.read(`/admin/kyc/${id}/files/SELFIE`)).status).toBe(429);
    expect((await admin.write(`/admin/kyc/${id}/nid`)).status).toBe(429);
  });
});
