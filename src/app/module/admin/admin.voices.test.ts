import { describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { wav } from "../../../test/sound.js";
import { lastSms, newAdmin, newCustomer } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import type { VoiceToHear, VoiceView } from "../voice/voice.interface.js";

async function recorded(name = "Order confirm") {
  const customer = await newCustomer();
  const { id } = (await customer.browser.record(name, wav(22))).body.data as VoiceView;
  return { ...customer, id };
}

describe("listening to recordings", () => {
  it("approves one once, and the customer hears about it", async () => {
    const [{ browser: admin, userId }, { browser, businessId, phone, id }] = [await newAdmin(), await recorded()];
    const waiting = (await everyPage<VoiceToHear>(admin, "/admin/voices")).find((voice) => voice.id === id);
    expect(waiting).toMatchObject({ name: "Order confirm", seconds: 22, business: { id: businessId } });
    expect((await admin.read("/admin/today")).body.data.waiting.voices).toBeGreaterThan(0);
    expect(Buffer.compare((await admin.read(`/admin/voices/${id}/sound`)).body as Buffer, wav(22))).toBe(0);

    const answers = [await admin.write(`/admin/voices/${id}/approve`), await admin.write(`/admin/voices/${id}/approve`)];
    expect(answers.map(({ body }) => body.code)).toEqual([undefined, "ALREADY_DONE"]);
    expect((await browser.read("/voices")).body.data.voices).toMatchObject([{ id, status: "APPROVED", refusedFor: null }]);
    expect((await everyPage<VoiceToHear>(admin, "/admin/voices")).some((voice) => voice.id === id)).toBe(false);
    await backgroundDone();
    expect(lastSms(phone)).toContain("অডিও ঠিক আছে");
    const logged = await prisma.activityLog.findMany({ where: { businessId, action: "voice.approved" } });
    expect(logged).toMatchObject([{ userId, note: "Order confirm" }]);
  });

  it("can take back an approved one", async () => {
    const [{ browser: admin }, { browser, phone, id }] = [await newAdmin(), await recorded()];
    await admin.write(`/admin/voices/${id}/approve`);
    const isApproved = async () => (await everyPage<VoiceToHear>(admin, "/admin/voices?tab=approved")).some((voice) => voice.id === id);
    expect(await isApproved()).toBe(true);
    const reason = "It speaks for a bank.";
    const answers = [await admin.write(`/admin/voices/${id}/refuse`, { reason }), await admin.write(`/admin/voices/${id}/refuse`, { reason })];
    expect(answers.map(({ body }) => body.code)).toEqual([undefined, "ALREADY_DONE"]);
    expect(await isApproved()).toBe(false);
    expect((await browser.read("/voices")).body.data.voices).toMatchObject([{ id, status: "REFUSED", refusedFor: reason }]);
    await backgroundDone();
    expect(lastSms(phone)).toContain(reason);
  });

  it("refuses one with a reason, and a new one takes its place", async () => {
    const [{ browser: admin }, { browser, phone, id }] = [await newAdmin(), await recorded()];
    expect((await admin.write(`/admin/voices/${id}/refuse`, {})).body.code).toBe("VALIDATION_FAILED");
    const reason = "We cannot hear the voice. Please record it again.";
    expect((await admin.write(`/admin/voices/${id}/refuse`, { reason })).status).toBe(200);
    expect((await browser.read("/voices")).body.data.voices).toMatchObject([{ id, status: "REFUSED", refusedFor: reason }]);
    await backgroundDone();
    expect(lastSms(phone)).toContain(reason);

    expect((await browser.record("Order confirm", wav(10))).status).toBe(201);
    expect((await browser.read("/voices")).body.data.voices).toMatchObject([{ status: "WAITING", refusedFor: null, seconds: 10 }]);
  });
});
