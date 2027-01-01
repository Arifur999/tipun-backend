import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { lockBusiness } from "../../lib/lockBusiness.js";
import { smsText } from "../../lib/messages.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import type { Customer, Me, Visitor } from "../auth/auth.interface.js";
import { refundable } from "../wallet/wallet.payout.js";
import { requirePassword } from "./account.password.js";
import { setStatus } from "./account.status.js";

const DAY = 86_400_000;
/** So long a closed account can be opened again. Then everything in it is deleted, see account.erase.ts. */
export const REOPEN_DAYS = 30;

export const reopenUntil = (closedAt: Date) => new Date(closedAt.getTime() + REOPEN_DAYS * DAY);
/** Accounts closed before this moment stay closed. */
export const lastReopen = () => new Date(Date.now() - REOPEN_DAYS * DAY);

/** Something that still costs money or brings it back. Nothing of it may be left when an account closes, or nobody would see that money again. */
async function isBusy(tx: Tx, businessId: string) {
  const ofTheirSoftware = { businessId, campaignId: null, isTest: false };
  const counts = [
    await tx.campaign.count({ where: { businessId, settledAt: null, status: { not: "DRAFT" } } }),
    await tx.sms.count({ where: { ...ofTheirSoftware, status: { in: ["QUEUED", "SENDING"] } } }),
    await tx.call.count({ where: { ...ofTheirSoftware, status: { in: ["QUEUED", "CALLING"] } } }),
    await tx.areaOrder.count({ where: { businessId, status: "ACCEPTED" } }),
    await tx.recharge.count({ where: { businessId, status: "PENDING" } }),
    await tx.payout.count({ where: { businessId, status: "WAITING" } }),
  ];
  return counts.some((count) => count > 0);
}

interface Closing {
  businessId: string;
  by: Me;
  /** Why a Super Admin did it, for our own list */
  reason?: string;
  visitor: Visitor;
}

/** Shuts an account the way a suspension does: no login, no key, nothing goes out. What is in it stays for a while, in case it was a mistake. */
export async function closeAccount({ businessId, by, reason, visitor }: Closing) {
  await prisma.$transaction(async (tx) => {
    // Whoever spends or gets money at this moment is done before we look, or finds the account closed
    await lockBusiness(tx, businessId);
    if (await isBusy(tx, businessId)) throw new AppError("STILL_BUSY");
    if ((await refundable(businessId, tx)).greaterThan(0)) throw new AppError("MONEY_LEFT");
    const now = new Date();
    const { count } = await tx.business.updateMany({ where: { id: businessId, suspendedAt: null }, data: { suspendedAt: now, closedAt: now } });
    if (count === 0) throw new AppError("ALREADY_DONE");
    await tx.areaOrder.updateMany({ where: { businessId, status: { in: ["ASKED", "PRICED"] } }, data: { status: "CANCELLED" } });
    await setStatus(tx, businessId, "SUSPENDED");
    await logActivity({ action: "account.closed", userId: by.id, businessId, note: reason, visitor }, tx);
  });
  await tellOwner(businessId, "SMS about a closed account", (language) => smsText.accountClosed(language, REOPEN_DAYS));
}

/** By the customer. Only the owner can, and only with the password. */
export async function closeMine(password: string, me: Customer, visitor: Visitor) {
  if (me.business.role !== "OWNER") throw new AppError("NOT_ALLOWED");
  await requirePassword(password, me, visitor);
  await closeAccount({ businessId: me.business.id, by: me, visitor });
}
