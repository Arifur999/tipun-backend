import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { auth } from "../../lib/auth.js";
import { prisma } from "../../lib/prisma.js";
import { networkOf } from "../../lib/throttle.js";
import { authHeaders } from "../auth/auth.better.js";
import type { Login, Me, Visitor } from "../auth/auth.interface.js";
import type { Device } from "./account.interface.js";

async function all({ me, sessionId }: Login): Promise<Device[]> {
  const sessions = await prisma.session.findMany({ where: { userId: me.id, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  return sessions.map(({ id, userAgent, ipAddress, createdAt }) => ({
    id,
    userAgent,
    // Better Auth keeps only the network of a long address and fills the rest with zeros
    ip: ipAddress && networkOf(ipAddress),
    since: createdAt,
    isThis: id === sessionId,
  }));
}

/**
 * The next login on every other device needs a code again. We cannot tell which remembered device a login belongs to,
 * so logging one of them out makes us forget them all, except this one.
 */
async function forgetOthers(me: Me, visitor: Visitor) {
  const { identifier } = await auth.api.findRememberedDevice({ body: { userId: me.id }, headers: authHeaders(visitor) });
  await prisma.verification.deleteMany({ where: { value: me.id, identifier: { startsWith: "trust-device-", not: identifier ?? undefined } } });
}

/** Logs one other device out, or all of them. This one has the normal log out. */
async function logOut({ me, sessionId }: Login, visitor: Visitor, id?: string) {
  if (id === sessionId) throw new AppError("NOT_ALLOWED");
  await forgetOthers(me, visitor);
  const { count } = await prisma.session.deleteMany({ where: { userId: me.id, id: id ?? { not: sessionId } } });
  if (count === 0 && id) throw new AppError("NOT_FOUND");
  if (count > 0) await logActivity({ action: "device.logged_out", userId: me.id, businessId: me.business?.id, visitor });
}

export const DeviceService = { all, logOut };
