import type { AccountLevel, KycFileKind, KycStep, Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { mail } from "../../lib/mail.js";
import { kycMail, smsText } from "../../lib/messages.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { openDetails } from "./kyc.details.js";
import { openFile } from "./kyc.files.js";
import type { CheckDetail, CheckView } from "./kyc.interface.js";
import { KYC_LIMITS } from "./kyc.limits.js";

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
    const note = `${check.step}${reason === null ? "" : `: ${reason}`}`;
    await logActivity({ action: reason === null ? "kyc.approved" : "kyc.sent_back", userId: admin.id, businessId: check.businessId, note, visitor }, tx);
    return check;
  });
  await tellOwner(businessId, step, reason);
}

/** Opens sending for this customer, so an open browser alone is not enough. Sending papers back opens nothing and asks nothing. */
async function approve(checkId: string, { submittedAt, password }: { submittedAt: Date; password: string }, admin: Me, visitor: Visitor) {
  await requirePassword(password, admin, visitor);
  await decide({ checkId, submittedAt, reason: null }, admin, visitor);
}

/** While the customer still works on it, or took it back, it is none of our business. */
const HANDED_IN = { status: { not: "OPEN" } } satisfies Prisma.KycCheckWhereInput;

const tabs = {
  waiting: { where: { status: "WAITING" }, orderBy: { submittedAt: "asc" } },
  done: { where: { status: { in: ["APPROVED", "SENT_BACK"] } }, orderBy: { decidedAt: "desc" } },
} satisfies Record<string, { where: Prisma.KycCheckWhereInput; orderBy: Prisma.KycCheckOrderByWithRelationInput }>;
export const CHECK_TABS = Object.keys(tabs) as [keyof typeof tabs];

const shown = { id: true, step: true, status: true, submittedAt: true, decidedAt: true, business: { select: { id: true, name: true, kind: true } } } as const;

async function list(tab: keyof typeof tabs, { take, skip }: Paging) {
  const { where, orderBy } = tabs[tab];
  const [checks, total] = await Promise.all([
    prisma.kycCheck.findMany({ where, orderBy, take, skip, select: shown }) satisfies Promise<CheckView[]>,
    prisma.kycCheck.count({ where }),
  ]);
  return { checks, total };
}

/** Other customers who gave the same NID number. Fine for someone with two shops, but also how a thief with one stolen card looks. */
const findSameNid = (nidHash: string, businessId: string) =>
  prisma.business.findMany({
    where: { id: { not: businessId }, kycChecks: { some: { nidHash } } },
    select: { id: true, name: true, suspendedAt: true },
    orderBy: { createdAt: "asc" },
    take: 20,
  });

/** One step with what was typed. The NID number stays masked here, and the papers are opened one by one. */
async function get(checkId: string): Promise<CheckDetail> {
  const check = await prisma.kycCheck.findUnique({
    where: { id: checkId, ...HANDED_IN },
    include: { files: { select: { kind: true, type: true } }, decidedBy: { select: { name: true } }, business: { include: { kycChecks: true } } },
  });
  if (!check) throw new AppError("NOT_FOUND");
  const { business } = check;
  const identity = business.kycChecks.find(({ step }) => step === "IDENTITY");
  const person = openDetails<"IDENTITY">(identity);
  const { id, step, status, submittedAt, decidedAt, decidedBy, reason, files } = check;
  return {
    ...{ id, step, status, submittedAt, decidedAt, reason, files },
    decidedBy: decidedBy?.name ?? null,
    business: { id: business.id, name: business.name, kind: business.kind, level: business.level, createdAt: business.createdAt },
    person: person && { ownerName: person.ownerName, nidEnding: person.nid.slice(-4), nidLength: person.nid.length },
    papers: step === "PAPERS" ? openDetails<"PAPERS">(check) : null,
    sameNid: identity?.nidHash ? await findSameNid(identity.nidHash, business.id) : [],
  };
}

/** Writes down who looks before they see anything. Counted, so a stolen login cannot carry all papers away. */
async function noteLook(tx: Tx, checkId: string, action: "kyc.opened" | "kyc.nid_seen", note: string | undefined, admin: Me, visitor: Visitor) {
  // Only the NID itself has a number
  const step = action === "kyc.nid_seen" ? { step: "IDENTITY" as const } : {};
  const check = await tx.kycCheck.findUnique({ where: { id: checkId, ...HANDED_IN, ...step } });
  if (!check) throw new AppError("NOT_FOUND");
  await logActivity({ action, userId: admin.id, businessId: check.businessId, note, visitor }, tx);
  return check;
}

async function open(checkId: string, kind: KycFileKind, admin: Me, visitor: Visitor) {
  await countTry(KYC_LIMITS.look, admin.id);
  return prisma.$transaction(async (tx) => {
    await noteLook(tx, checkId, "kyc.opened", kind, admin, visitor);
    return openFile(tx, checkId, kind);
  });
}

async function showNid(checkId: string, admin: Me, visitor: Visitor) {
  await countTry(KYC_LIMITS.look, admin.id);
  const check = await prisma.$transaction((tx) => noteLook(tx, checkId, "kyc.nid_seen", undefined, admin, visitor));
  const person = openDetails<"IDENTITY">(check);
  if (!person) throw new AppError("NOT_FOUND");
  return { nid: person.nid };
}

export const KycReview = { list, get, approve, decide, open, showNid };
