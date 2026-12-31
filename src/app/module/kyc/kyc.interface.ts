import type { AccountLevel, BusinessKind, KycFileKind, KycStatus, KycStep } from "../../../generated/prisma/client.js";

/** What we keep encrypted about each step */
export interface KycDetails {
  IDENTITY: { ownerName: string; nid: string };
  PAPERS: { businessName: string; senderName: string | null };
}

interface StepView<T> {
  status: KycStatus;
  /** Which files we have. Nobody can download them again, so a stolen login does not give away an NID. */
  files: KycFileKind[];
  reason: string | null;
  submittedAt: Date | null;
  details: T | null;
}

export interface KycView {
  IDENTITY: StepView<{ ownerName: string; nidEnding: string }>;
  PAPERS: StepView<KycDetails["PAPERS"]>;
}

export interface NewFile {
  step: KycStep;
  kind: KycFileKind;
  data: Buffer;
}

/** A step in the list of a Super Admin */
export interface CheckView {
  id: string;
  step: KycStep;
  status: KycStatus;
  submittedAt: Date | null;
  decidedAt: Date | null;
  business: { id: string; name: string; kind: BusinessKind };
}

/** Everything about one step that a Super Admin needs to decide */
export interface CheckDetail extends Omit<CheckView, "business"> {
  reason: string | null;
  decidedBy: string | null;
  files: { kind: KycFileKind; type: string }[];
  business: { id: string; name: string; kind: BusinessKind; level: AccountLevel; createdAt: Date };
  person: { ownerName: string; nidEnding: string; nidLength: number } | null;
  /** Only for the step with the business papers */
  papers: KycDetails["PAPERS"] | null;
  sameNid: { id: string; name: string; suspendedAt: Date | null }[];
}
