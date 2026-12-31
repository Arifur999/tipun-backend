import { prisma } from "./prisma.js";

/** Removes what has run out: unfinished sign ups (they hold a password hash), old codes, logins and counters. */
export async function removeExpired() {
  const expired = { lt: new Date() };
  await prisma.signupRequest.deleteMany({ where: { expiresAt: expired } });
  await prisma.verification.deleteMany({ where: { expiresAt: expired } });
  await prisma.session.deleteMany({ where: { expiresAt: expired } });
  await prisma.throttle.deleteMany({ where: { resetAt: expired } });
}
