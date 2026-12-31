import { prisma, type Tx } from "./prisma.js";

/** Remembered devices, half-finished logins and links to set a new password */
export const endLoginSteps = (userId: string, db: Tx = prisma) => db.verification.deleteMany({ where: { value: userId } });

/** For a lost phone: nobody who is logged in stays in, and no browser is remembered. */
export async function logOutEverywhere(userId: string, tx: Tx) {
  await tx.session.deleteMany({ where: { userId } });
  await endLoginSteps(userId, tx);
}

/**
 * For a new password, among others. Ends whatever was started with the old one, also a new email that still waits for its link:
 * someone who knew the old password may have asked for it.
 */
export async function endOldTrust(userId: string, db: Tx = prisma) {
  await endLoginSteps(userId, db);
  // These rows also hold the address, see auth.email.ts
  await db.verification.deleteMany({ where: { identifier: { startsWith: "confirm-email:" }, value: { contains: userId } } });
  await db.user.updateMany({ where: { id: userId, emailVerified: true }, data: { pendingEmail: null } });
}

/** For someone we shut out, and once more when they may come back: nothing they had open before works again. */
export async function shutOut(userIds: string[], tx: Tx) {
  await tx.session.deleteMany({ where: { userId: { in: userIds } } });
  for (const userId of userIds) await endOldTrust(userId, tx);
}
