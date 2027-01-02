import { eraseClosed } from "../module/account/account.erase.js";
import { prisma } from "./prisma.js";

const DAY = 86_400_000;

/** Removes what has run out: unfinished sign ups (they hold a password hash), invites nobody used, old codes, logins, counters, what test keys did, messages to webhooks, papers nobody handed in and what closed accounts held. */
export async function removeExpired() {
  const expired = { lt: new Date() };
  await prisma.signupRequest.deleteMany({ where: { expiresAt: expired } });
  await prisma.teamInvite.deleteMany({ where: { expiresAt: expired } });
  await prisma.verification.deleteMany({ where: { expiresAt: expired } });
  await prisma.session.deleteMany({ where: { expiresAt: expired } });
  await prisma.throttle.deleteMany({ where: { resetAt: expired } });
  await prisma.otp.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 7 * DAY) } } });
  const tests = { apiKey: { kind: "TEST" as const }, createdAt: { lt: new Date(Date.now() - 30 * DAY) } };
  await prisma.sms.deleteMany({ where: tests });
  await prisma.call.deleteMany({ where: tests });
  await prisma.webhook.updateMany({ where: { oldSecretUntil: expired }, data: { oldSecret: null, oldSecretUntil: null } });
  await prisma.webhookEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * DAY) } } });
  await prisma.flag.deleteMany({ where: { closedAt: { lt: new Date(Date.now() - 365 * DAY) } } });
  await prisma.kycCheck.deleteMany({ where: { status: { in: ["OPEN", "SENT_BACK"] }, updatedAt: { lt: new Date(Date.now() - 90 * DAY) } } });
  await eraseClosed();
}
