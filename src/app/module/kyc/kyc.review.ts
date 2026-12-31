import type { AccountLevel, KycFileKind, KycStep } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { mail } from "../../lib/mail.js";
import { kycMail, smsText } from "../../lib/messages.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { openFile } from "./kyc.files.js";

interface Decision {
  checkId: string;
  /** What the admin looked at. When the customer handed in something newer meanwhile, the decision does not count. */
  submittedAt: Date;
  /** Null approves. Otherwise the customer gets exactly these words. */
  reason: string | null;
}

/** Business papers count only on top of a checked NID. */
async function levelUp(tx: Tx, businessId: string, step: KycStep) {
  const isPapers = step === "PAPERS";
  const from: AccountLevel = isPapers ? "VERIFIED" : "STARTER";
  const { count } = await tx.business.updateMany({ where: { id: businessId, level: from }, data: { level: isPapers ? "FULL" : "VERIFIED" } });
  if (count === 0) throw new AppError("KYC_NEEDED");
}

/** Tells the owner by SMS and mail. The decision stands even when neither arrives, the panel shows it too. */
async function tellOwner(businessId: string, step: KycStep, reason: string | null) {
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  inBackground("SMS about papers", () => sms.send(user.phone, smsText.kyc(user.language, reason)));
  inBackground("Mail about papers", () => mail.send({ to: user.email, ...kycMail(user.language, step, reason) }));
}

/** Approves a step or sends it back. Only a Super Admin may call this. */
async function decide({ checkId, submittedAt, reason }: Decision, admin: Me, visitor: Visitor) {
  const { businessId, step } = await prisma.$transaction(async (tx) => {
    const [check] = await tx.kycCheck.updateManyAndReturn({
      where: { id: checkId, status: "WAITING", submittedAt },
      data: { status: reason === null ? "APPROVED" : "SENT_BACK", reason, decidedAt: new Date(), decidedById: admin.id },
    });
    if (!check) throw new AppError("KYC_CLOSED");
    if (reason === null) await levelUp(tx, check.businessId, check.step);
    await logActivity({ action: reason === null ? "kyc.approved" : "kyc.sent_back", userId: admin.id, businessId: check.businessId, visitor }, tx);
    return check;
  });
  await tellOwner(businessId, step, reason);
}

/** Opens one paper. Who looked and when is written down first. */
const open = (checkId: string, kind: KycFileKind, admin: Me, visitor: Visitor) =>
  prisma.$transaction(async (tx) => {
    const { businessId } = await tx.kycCheck.findUniqueOrThrow({ where: { id: checkId }, select: { businessId: true } });
    await logActivity({ action: "kyc.opened", userId: admin.id, businessId, visitor }, tx);
    return openFile(tx, checkId, kind);
  });

export const KycReview = { decide, open };
