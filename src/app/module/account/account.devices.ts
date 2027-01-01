import type { Prisma } from "../../../generated/prisma/client.js";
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

/** Every other browser that may log in without a code */
async function rememberedOthers(me: Me, visitor: Visitor) {
  const { identifier } = await auth.api.findRememberedDevice({ body: { userId: me.id }, headers: authHeaders(visitor) });
  return { value: me.id, identifier: { startsWith: "trust-device-", not: identifier ?? undefined } } satisfies Prisma.VerificationWhereInput;
}

/** How many there are. Some may have no login right now, so the list of devices does not show them. */
const countRemembered = async (me: Me, visitor: Visitor) =>
  prisma.verification.count({ where: { ...(await rememberedOthers(me, visitor)), expiresAt: { gt: new Date() } } });

/**
 * Logs one other device out, or all of them. This one has the normal log out. We cannot tell which remembered browser a login belongs to,
 * so they all need a code again next time, except this one.
 */
async function logOut({ me, sessionId }: Login, visitor: Visitor, id?: string) {
  if (id === sessionId) throw new AppError("NOT_ALLOWED");
  const remembered = await rememberedOthers(me, visitor);
  await prisma.$transaction(async (tx) => {
    const { count: sessions } = await tx.session.deleteMany({ where: { userId: me.id, id: id ?? { not: sessionId } } });
    if (sessions === 0 && id) throw new AppError("NOT_FOUND");
    const { count: browsers } = await tx.verification.deleteMany({ where: remembered });
    if (sessions + browsers > 0) await logActivity({ action: "device.logged_out", userId: me.id, businessId: me.business?.id, visitor }, tx);
  });
}

export const DeviceService = { all, countRemembered, logOut };
