import { env } from "../../../config/env.js";
import { inBackground } from "../../lib/background.js";
import { mail } from "../../lib/mail.js";
import { workMail, WORK_KINDS, type Work } from "../../lib/messages.js";
import { changePlatform, readPlatform } from "../../lib/platform.js";
import { prisma } from "../../lib/prisma.js";
import { whatWaits } from "./admin.today.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Waiting = Record<Work, number>;
const numbers = (count: (kind: Work) => number) => Object.fromEntries(WORK_KINDS.map((kind) => [kind, count(kind)])) as Waiting;

/**
 * A mail to every Super Admin when something new waits for a decision, at most one an hour, and once a day as long as something is left.
 * Customers wait for us, so nobody should have to open the panel just to see whether there is work.
 */
export async function tellAdmins(now = new Date()) {
  const [waits, { told, toldAt }] = await Promise.all([whatWaits(), readPlatform()]);
  const waiting = numbers((kind) => waits[kind].count);
  const before = numbers((kind) => told?.[kind] ?? 0);
  const passed = toldAt ? now.getTime() - toldAt.getTime() : Infinity;
  // One may be decided and another one come between two looks, and then the number is the same
  const isNew = WORK_KINDS.some((kind) => waiting[kind] > before[kind] || (toldAt && (waits[kind].newest ?? 0) > toldAt));
  const isLeft = WORK_KINDS.some((kind) => waiting[kind] > 0);

  if (!(isNew && passed >= HOUR) && !(isLeft && passed >= DAY)) {
    // What was decided meanwhile counts as new when it comes again
    const fewer = numbers((kind) => Math.min(before[kind], waiting[kind]));
    if (WORK_KINDS.some((kind) => fewer[kind] < before[kind])) await changePlatform(prisma, { told: fewer });
    return;
  }
  // Another copy of the API may be doing the same right now, and only one of them gets to send
  await changePlatform(prisma, {});
  const { count } = await prisma.platform.updateMany({ where: { toldAt }, data: { told: waiting, toldAt: now } });
  if (count === 0) return;
  const admins = await prisma.user.findMany({ where: { role: "SUPER_ADMIN", emailVerified: true }, select: { email: true, language: true } });
  for (const { email, language } of admins) {
    const url = new URL(language === "en" ? "/en/admin" : "/admin", env.WEB_URL).toString();
    inBackground("A mail about waiting work", () => mail.send({ to: email, ...workMail(language, waiting, url) }));
  }
}
