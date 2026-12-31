import { expect, it } from "vitest";
import { newSoftware } from "../../test/software.js";
import { PASSWORD } from "../../test/website.js";
import { backgroundDone } from "./background.js";
import { removeExpired } from "./cleanup.js";
import { prisma } from "./prisma.js";

const send = { to: "01712345678", text: "Your order is on its way." };
const longAgo = { createdAt: new Date(Date.now() - 31 * 86_400_000) };

it("forgets what a test key sent after 30 days, and never what a live key sent", async () => {
  const [live, test] = [await newSoftware(), await newSoftware("TEST")];
  for (const { software, businessId } of [live, test]) {
    await software.send("/sms", send);
    await prisma.sms.updateMany({ where: { businessId }, data: longAgo });
    await software.send("/sms", send);
  }
  await backgroundDone();
  await removeExpired();
  expect(await prisma.sms.count({ where: { businessId: live.businessId } })).toBe(2);
  expect(await prisma.sms.count({ where: { businessId: test.businessId } })).toBe(1);
});

it("forgets the old secret of a webhook once it does not count any more", async () => {
  const { browser, businessId } = await newSoftware();
  await browser.change("/webhook", { url: "http://127.0.0.1:1/", password: PASSWORD });
  await browser.write("/webhook/secret", { password: PASSWORD });
  await removeExpired();
  expect(await prisma.webhook.findUnique({ where: { businessId } })).toMatchObject({ oldSecret: expect.any(String) });
  await prisma.webhook.update({ where: { businessId }, data: { oldSecretUntil: new Date(Date.now() - 1000) } });
  await removeExpired();
  expect(await prisma.webhook.findUnique({ where: { businessId } })).toMatchObject({ oldSecret: null, oldSecretUntil: null });
});
