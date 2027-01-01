import type { User } from "../../../generated/prisma/client.js";
import { logActivity } from "../../lib/activity.js";
import { prisma } from "../../lib/prisma.js";
import { shutOut } from "../../lib/trust.js";
import { logger } from "../../shared/logger.js";
import { refundable } from "../wallet/wallet.payout.js";
import { lastReopen } from "./account.closing.js";

const HERE = { ip: "server", userAgent: "cleanup" };
/** Deleting starts this long after the last moment a Super Admin could open the account again, so both never happen at once. */
const HOUR = 3_600_000;

/** Everything they uploaded, wrote, recorded and sent. Lines about money stay, and so do the log and our own notes about broken rules. */
async function eraseContent(businessId: string) {
  const mine = { where: { businessId } };
  await prisma.webhook.deleteMany(mine);
  await prisma.otp.deleteMany(mine);
  // A call points at its SMS, and both at their campaign and key
  await prisma.call.deleteMany(mine);
  await prisma.sms.deleteMany(mine);
  await prisma.campaign.deleteMany(mine);
  await prisma.apiKey.deleteMany(mine);
  await prisma.contactList.deleteMany(mine);
  await prisma.stoppedNumber.deleteMany(mine);
  await prisma.areaOrder.updateMany({ ...mine, data: { text: null, places: null, note: null, offerNote: null } });
  await prisma.voice.deleteMany(mine);
  await prisma.kycCheck.deleteMany(mine);
}

/** Takes the login away. The name and the number stay with the lines about money, but the number and the email are free for a new account. */
async function erasePeople(businessId: string, people: User[]) {
  await prisma.$transaction(async (tx) => {
    const erased = { erasedAt: new Date(), senderName: null, knownLinks: [], level: "STARTER" as const };
    // Two servers may do this at the same moment
    const { count } = await tx.business.updateMany({ where: { id: businessId, erasedAt: null }, data: erased });
    if (count === 0) return;
    for (const { id, phone } of people) {
      await shutOut([id], tx);
      await tx.account.deleteMany({ where: { userId: id } });
      await tx.twoFactor.deleteMany({ where: { userId: id } });
      const unused = `closed-${id}`;
      await tx.user.update({
        where: { id },
        data: { phone: unused, oldPhone: phone, email: `${unused}@tipun.invalid`, emailVerified: false, pendingEmail: null },
      });
      await logActivity({ action: "account.erased", userId: id, businessId, visitor: HERE }, tx);
    }
  });
}

/** A payment can arrive after the account was closed. */
async function hasMoney(businessId: string) {
  const isComing = await prisma.recharge.count({ where: { businessId, status: "PENDING" } });
  const isLeaving = await prisma.payout.count({ where: { businessId, status: "WAITING" } });
  return isComing + isLeaving > 0 || (await refundable(businessId)).greaterThan(0);
}

/** Deletes what accounts held that were closed a while ago. Cut off half way, the next round goes on with it. */
export async function eraseClosed() {
  const closed = await prisma.business.findMany({
    where: { closedAt: { lt: new Date(lastReopen().getTime() - HOUR) }, erasedAt: null },
    include: { members: { include: { user: true } } },
  });
  for (const { id, members } of closed) {
    if (await hasMoney(id)) {
      logger.error(`The closed account ${id} still has money. Someone has to send it back.`);
      continue;
    }
    await eraseContent(id);
    await erasePeople(
      id,
      members.map(({ user }) => user),
    );
  }
}
