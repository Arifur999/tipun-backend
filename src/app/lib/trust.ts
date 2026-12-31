import { prisma, type Tx } from "./prisma.js";

/** Remembered devices, half-finished logins and links to set a new password */
export const endLoginSteps = (userId: string, db: Tx = prisma) => db.verification.deleteMany({ where: { value: userId } });

/** For a lost phone: nobody who is logged in stays in, and no browser is remembered. */
export async function logOutEverywhere(userId: string, tx: Tx) {
  await tx.session.deleteMany({ where: { userId } });
  await endLoginSteps(userId, tx);
}

/**
 * For a new password. Ends whatever was started with the old one, also a new email that still waits for its link:
 * someone who knew the old password may have asked for it.
 */
export async function endOldTrust(userId: string) {
  await endLoginSteps(userId);
  // These rows also hold the address, see auth.email.ts
  await prisma.verification.deleteMany({ where: { identifier: { startsWith: "confirm-email:" }, value: { contains: userId } } });
  await prisma.user.updateMany({ where: { id: userId, emailVerified: true }, data: { pendingEmail: null } });
}
