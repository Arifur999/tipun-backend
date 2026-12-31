import { randomBytes } from "node:crypto";
import { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { auth } from "../../lib/auth.js";
import { prisma } from "../../lib/prisma.js";
import { logOutEverywhere } from "../../lib/trust.js";
import { isGuessable } from "../../utils/password.js";
import { forgetApp } from "../account/account.app.js";
import { standInEmail } from "./auth.email.js";
import type { AdminInput } from "./auth.validation.js";

/** Whoever can start this has the server and the database already, so there is nobody to ask who they are. */
const HERE = { ip: "server", userAgent: "makeAdmin" };

/**
 * Makes a Super Admin. No page and no address can do this, only the script on the server.
 * The first thing the panel asks them for is an authenticator app.
 */
export async function makeAdmin({ name, phone, email, password }: AdminInput) {
  if (isGuessable(password, { phone, email })) throw new AppError("WEAK_PASSWORD");
  const { password: hasher } = await auth.$context;
  const passwordHash = await hasher.hash(password);
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          ...{ name, phone, role: "SUPER_ADMIN" },
          email: standInEmail(phone),
          pendingEmail: email,
          twoFactor: { create: { secret: randomBytes(32).toString("hex"), backupCodes: "" } },
        },
      });
      await tx.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
      await logActivity({ action: "account.created", userId: user.id, note: "SUPER_ADMIN", visitor: HERE }, tx);
      return user.id;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new AppError("PHONE_TAKEN");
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
