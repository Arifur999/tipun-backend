import { auth } from "../../lib/auth.js";
import { prisma } from "../../lib/prisma.js";
import type { Login, Visitor } from "../auth/auth.interface.js";
import { DeviceService } from "./account.devices.js";
import type { AccountView } from "./account.interface.js";

async function countBackupCodes(userId: string) {
  const { backupCodes } = await auth.api.viewBackupCodes({ body: { userId } });
  return backupCodes.length;
}

/** How this person logs in, and where they are logged in now. */
async function get(login: Login, visitor: Visitor): Promise<AccountView> {
  const userId = login.me.id;
  const [account, app, devices, remembered] = await Promise.all([
    prisma.account.findFirstOrThrow({ where: { userId, providerId: "credential" }, select: { updatedAt: true } }),
    prisma.twoFactor.findUniqueOrThrow({ where: { userId }, select: { verified: true } }),
    DeviceService.all(login),
    DeviceService.countRemembered(login.me, visitor),
  ]);
  return {
    passwordChangedAt: account.updatedAt,
    app: { on: app.verified, backupCodes: app.verified ? await countBackupCodes(userId) : 0 },
    devices,
    remembered,
  };
}

export const AccountService = { get };
