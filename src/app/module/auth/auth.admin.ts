import AppError from "../../errorHelpers/AppError.js";
import { isTaken } from "../../errorHelpers/databaseError.js";
import { logActivity } from "../../lib/activity.js";
import { prisma } from "../../lib/prisma.js";
import { logOutEverywhere } from "../../lib/trust.js";
import { isGuessable } from "../../utils/password.js";
import { forgetApp } from "../account/account.app.js";
import { addLogin, hashPassword } from "./auth.newLogin.js";
import type { AdminInput } from "./auth.validation.js";

/** Whoever can start this has the server and the database already, so there is nobody to ask who they are. */
const HERE = { ip: "server", userAgent: "makeAdmin" };

/**
 * Makes a Super Admin. No page and no address can do this, only the script on the server.
 * The first thing the panel asks them for is an authenticator app.
 */
export async function makeAdmin({ name, phone, email, password }: AdminInput) {
  if (isGuessable(password, { phone, email })) throw new AppError("WEAK_PASSWORD");
  const passwordHash = await hashPassword(password);
  try {
    return await prisma.$transaction(async (tx) => {
      const userId = await addLogin(tx, { name, phone, email, role: "SUPER_ADMIN", passwordHash });
      await logActivity({ action: "account.created", userId, note: "SUPER_ADMIN", visitor: HERE }, tx);
      return userId;
    });
  } catch (error) {
    if (isTaken(error)) throw new AppError("PHONE_TAKEN");
    throw error;
  }
}

/** For a Super Admin who lost both the phone and the backup codes. Like making one, this works only on the server itself. */
export async function turnOffAdminApp(phone: string) {
  const user = await prisma.user.findUnique({ where: { phone, role: "SUPER_ADMIN" } });
  if (!user) throw new AppError("NOT_FOUND");
  await prisma.$transaction(async (tx) => {
    await forgetApp(user.id, tx);
    await logOutEverywhere(user.id, tx);
    await logActivity({ action: "app.off", userId: user.id, visitor: { ip: "server", userAgent: "turnOffApp" } }, tx);
  });
}
