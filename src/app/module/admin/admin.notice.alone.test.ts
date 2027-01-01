import { beforeEach, describe, expect, it } from "vitest";
import { handIn, newStarter } from "../../../test/kyc.js";
import { mailSent, newAdmin } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { tellAdmins } from "./admin.notice.js";

const HOUR = 3_600_000;
const start = Date.now();

beforeEach(async () => {
  await prisma.platform.upsert({ where: { id: 1 }, create: {}, update: { toldAt: null } });
});

async function newPapers() {
  const { browser, businessId } = await newStarter();
  await handIn(browser, "IDENTITY", "1234567890");
  return businessId;
}

describe("a mail about waiting work", () => {
  it("comes when there is something new, at most once an hour, and once a day as a reminder", async () => {
    const { email } = await newAdmin();
    const mails = async (hours: number) => {
      await tellAdmins(new Date(start + hours * HOUR));
      await backgroundDone();
      return mailSent.mock.calls.filter(([{ to }]) => to === email).length;
    };
    const first = await newPapers();
    expect(await mails(0)).toBe(1);
    await newPapers();
    expect(await mails(0.5)).toBe(1);
    expect(await mails(1.1)).toBe(2);
    expect(await mails(5)).toBe(2);
    // One is done and another one comes
    await prisma.kycCheck.updateMany({ where: { businessId: first }, data: { status: "APPROVED" } });
    expect(await mails(6)).toBe(2);
    await newPapers();
    expect(await mails(7)).toBe(3);
    expect(await mails(32)).toBe(4);

    const { subject, text } = mailSent.mock.calls.filter(([{ to }]) => to === email).at(-1)?.[0] ?? {};
    expect(subject).toBe("Tipun: কাজ অপেক্ষায় আছে");
    expect(text).toMatch(/যাচাইয়ের কাগজ: [০-৯]/);
    expect(text).toContain("/admin");
    expect(text).not.toContain("Nusrat");
  });

  it("comes for a new one also when another was decided at the same time", async () => {
    const [{ email }, first] = [await newAdmin(), await newPapers()];
    await tellAdmins(new Date(Date.now() - 2 * HOUR));
    await prisma.kycCheck.updateMany({ where: { businessId: first }, data: { status: "APPROVED" } });
    await newPapers();
    await tellAdmins();
    await backgroundDone();
    expect(mailSent.mock.calls.filter(([{ to }]) => to === email)).toHaveLength(2);
  });

  it("is sent by one copy of the API when two look at the same moment", async () => {
    const { email } = await newAdmin();
    await newPapers();
    await Promise.all([tellAdmins(new Date(start)), tellAdmins(new Date(start))]);
    await backgroundDone();
    expect(mailSent.mock.calls.filter(([{ to }]) => to === email)).toHaveLength(1);
  });
});
