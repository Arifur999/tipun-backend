import type { KycFileKind, KycStatus, KycStep } from "../../../generated/prisma/client.js";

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
