import type { KycCheck, KycFileKind, KycStep } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import { keyedHash } from "../../utils/secrets.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { openDetails, sealDetails } from "./kyc.details.js";
import { belongsTo, NEEDED, putFile } from "./kyc.files.js";
import type { KycDetails, KycView, NewFile } from "./kyc.interface.js";
import { KYC_LIMITS } from "./kyc.limits.js";

/** While a step waits or is approved, nobody can change what we are looking at. */
const CHANGEABLE = { status: { in: ["OPEN", "SENT_BACK"] } } satisfies { status: { in: KycCheck["status"][] } };

async function get({ business }: Customer): Promise<KycView> {
  const checks = await prisma.kycCheck.findMany({ where: { businessId: business.id }, include: { files: { select: { kind: true } } } });
  const viewOf = (step: KycStep) => {
    const check = checks.find((one) => one.step === step);
    const files: KycFileKind[] = check?.files.map(({ kind }) => kind) ?? [];
    return { check, view: { status: check?.status ?? "OPEN", files, reason: check?.reason ?? null, submittedAt: check?.submittedAt ?? null } };
  };
  const [identity, papers] = [viewOf("IDENTITY"), viewOf("PAPERS")];
  const person = openDetails<"IDENTITY">(identity.check);
  return {
    IDENTITY: { ...identity.view, details: person && { ownerName: person.ownerName, nidEnding: person.nid.slice(-4) } },
    PAPERS: { ...papers.view, details: openDetails<"PAPERS">(papers.check) },
  };
}

/** Finds the step when it can still be changed, and keeps others from changing it until the transaction ends. */
async function lock(tx: Tx, businessId: string, step: KycStep) {
  const [check] = await tx.kycCheck.updateManyAndReturn({ where: { businessId, step, ...CHANGEABLE }, data: { updatedAt: new Date() } });
  if (!check) throw new AppError("KYC_CLOSED");
  return check;
}

async function saveFile({ step, kind, data }: NewFile, { business }: Customer) {
  if (!belongsTo(step, kind)) throw new AppError("NOT_FOUND");
  await countTry(KYC_LIMITS.upload, business.id);
  await prisma.kycCheck.createMany({ data: { businessId: business.id, step }, skipDuplicates: true });
  await prisma.$transaction(async (tx) => putFile(tx, (await lock(tx, business.id, step)).id, kind, data));
}

/** Hands a step in. Business papers can follow as soon as the NID is on its way, so nobody has to wait twice. */
async function submit<S extends KycStep>(step: S, details: KycDetails[S], me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  // We send the answer there too
  if (!me.emailVerified) throw new AppError("EMAIL_NOT_CONFIRMED");
  await countTry(KYC_LIMITS.submit, businessId);
  if (step === "PAPERS" && !(await prisma.kycCheck.findFirst({ where: { businessId, step: "IDENTITY", status: { in: ["WAITING", "APPROVED"] } } })))
    throw new AppError("KYC_NEEDED");
  await prisma.kycCheck.createMany({ data: { businessId, step }, skipDuplicates: true });
  await prisma.$transaction(async (tx) => {
    const { id } = await lock(tx, businessId, step);
    if ((await tx.kycFile.count({ where: { checkId: id, kind: { in: NEEDED[step] } } })) < NEEDED[step].length) throw new AppError("FILES_MISSING");
    const nidHash = "nid" in details ? keyedHash(`nid:${details.nid}`) : null;
    await tx.kycCheck.update({
      where: { id },
      data: { status: "WAITING", details: sealDetails(id, details), nidHash, reason: null, submittedAt: new Date(), decidedAt: null, decidedById: null },
    });
    await logActivity({ action: "kyc.submitted", userId: me.id, businessId, visitor }, tx);
  });
}

/** Takes a step back before we looked at it, to change something. */
async function takeBack(step: KycStep, { business }: Customer) {
  const { count } = await prisma.kycCheck.updateMany({ where: { businessId: business.id, step, status: "WAITING" }, data: { status: "OPEN" } });
  if (count === 0) throw new AppError("KYC_CLOSED");
}

export const KycService = { get, saveFile, submit, takeBack };
