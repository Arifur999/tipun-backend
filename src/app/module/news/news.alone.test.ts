import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { Browser, mailSent, newAdmin, newCustomer, PASSWORD } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import { mailNews } from "./news.mail.js";

const bn = { title: "নতুন দাম", text: "১ ফেব্রুয়ারি থেকে SMS-এর দাম কমছে।\nপ্যানেলে দেখুন।" };
const en = { title: "New prices", text: "SMS cost less from 1 February." };
const notice = (more: object = {}) => ({ id: randomUUID(), bn, en, endsAt: null, byMail: false, password: PASSWORD, ...more });
const shown = async (browser: Browser) => (await browser.read("/news")).body.data as { id: string }[];

beforeEach(async () => {
  await prisma.news.deleteMany();
  mailSent.mockClear();
});

describe("a notice to every customer", () => {
  it("is shown to all of them until each of them closes it", async () => {
    const { browser: admin, userId } = await newAdmin();
    const [one, two] = [await newCustomer(), await newCustomer()];
    const form = notice();
    expect((await admin.write("/admin/news", form)).status).toBe(200);
    // Pressing the button twice makes one
    expect((await admin.write("/admin/news", form)).status).toBe(200);
    expect(await shown(one.browser)).toEqual([{ id: form.id, bn, en, createdAt: expect.any(String) }]);
    for (let time = 0; time < 2; time++) expect((await one.browser.write(`/news/${form.id}/close`)).status).toBe(200);
    expect(await shown(one.browser)).toEqual([]);
    expect(await shown(two.browser)).toHaveLength(1);
    expect(await prisma.activityLog.count({ where: { userId, action: "news.added", note: bn.title } })).toBe(1);
  });

  it("is gone after its last day, or when a Super Admin ends it", async () => {
    const { browser: admin } = await newAdmin();
    const { browser } = await newCustomer();
    const [short, long] = [notice({ endsAt: new Date(Date.now() + 60_000).toISOString() }), notice({ en: null })];
    await admin.write("/admin/news", short);
    await admin.write("/admin/news", long);
    expect((await shown(browser)).map(({ id }) => id)).toEqual([long.id, short.id]);
    await prisma.news.update({ where: { id: short.id }, data: { endsAt: new Date() } });
    expect(await shown(browser)).toMatchObject([{ id: long.id, en: null }]);

    expect((await admin.write(`/admin/news/${long.id}/end`)).status).toBe(200);
    expect(await shown(browser)).toEqual([]);
    expect((await admin.write(`/admin/news/${long.id}/end`)).body.code).toBe("ALREADY_DONE");
    expect((await admin.write(`/admin/news/${randomUUID()}/end`)).body.code).toBe("NOT_FOUND");
    expect((await admin.read("/admin/news")).body).toMatchObject({
      meta: { total: 2 },
      data: [{ id: long.id, endsAt: expect.any(String), mail: null }, { id: short.id }],
    });
  });

  it("needs the password, and words that make sense", async () => {
    const { browser: admin } = await newAdmin();
    expect((await admin.write("/admin/news", notice({ password: "not-the-password-9" }))).body.code).toBe("WRONG_PASSWORD");
    const wrong = [{ bn: { title: "", text: "abc" } }, { en: { title: "Two\nlines", text: "abc" } }, { endsAt: new Date(Date.now() - 1000).toISOString() }];
    for (const more of wrong) expect((await admin.write("/admin/news", notice(more))).body.code).toBe("VALIDATION_FAILED");
    expect(await prisma.news.count()).toBe(0);
  });

  it("is for customers who are logged in", async () => {
    const { browser: admin } = await newAdmin();
    expect((await new Browser().read("/news")).body.code).toBe("NOT_LOGGED_IN");
    expect((await admin.read("/news")).body.code).toBe("NOT_ALLOWED");
    expect((await (await newCustomer()).browser.write(`/news/${randomUUID()}/close`)).body.code).toBe("NOT_FOUND");
  });
});

describe("a notice by mail", () => {
  const everyRound = async () => {
    for (let round = 0; round < 200 && (await prisma.news.count({ where: { byMail: true, mailedAt: null } })) > 0; round++) await mailNews();
  };
  const mailsTo = (email: string) => mailSent.mock.calls.filter(([{ to }]) => to === email).map(([{ subject, text }]) => ({ subject, text }));

  it("goes once to every owner with a confirmed email, in their language", async () => {
    const { browser: admin, email: ours } = await newAdmin();
    const people = await Promise.all(Array.from({ length: 23 }, () => newCustomer()));
    const [english, unconfirmed, banned] = [await newCustomer(), await newCustomer(), await newCustomer()];
    await prisma.user.update({ where: { id: english.userId }, data: { language: "en" } });
    await prisma.user.update({ where: { id: unconfirmed.userId }, data: { emailVerified: false } });
    await prisma.business.update({ where: { id: banned.businessId }, data: { suspendedAt: new Date() } });
    const form = notice({ byMail: true });
    await admin.write("/admin/news", form);
    // Two servers at the same moment
    await Promise.all([mailNews(), mailNews()]);
    await everyRound();
    for (const { email } of people) expect(mailsTo(email)).toMatchObject([{ subject: bn.title }]);
    expect(mailsTo(english.email)).toMatchObject([{ subject: en.title, text: expect.stringContaining(en.text) }]);
    for (const email of [unconfirmed.email, banned.email, ours]) expect(mailsTo(email)).toEqual([]);
    const [{ mail }] = (await admin.read("/admin/news")).body.data;
    expect(mail).toEqual({ sent: mailSent.mock.calls.length, isDone: true });
  });

  it("goes on when one mail fails, and stops when the notice is ended", async () => {
    const { browser: admin } = await newAdmin();
    await newCustomer();
    mailSent.mockRejectedValueOnce(new Error("The mail supplier is down"));
    const form = notice({ byMail: true });
    await admin.write("/admin/news", form);
    await mailNews();
    const before = mailSent.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    await admin.write(`/admin/news/${form.id}/end`);
    await mailNews();
    expect(mailSent.mock.calls.length).toBe(before);
  });
});
