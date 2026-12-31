import type { BusinessKind, VoiceStatus } from "../../../generated/prisma/client.js";

export interface VoiceView {
  id: string;
  name: string;
  status: VoiceStatus;
  /** Why we did not take it, for the customer to read */
  refusedFor: string | null;
  seconds: number;
  createdAt: Date;
}

export interface Voices {
  /** Without a call supplier nothing about calls works yet */
  callsAreOn: boolean;
  voices: VoiceView[];
}

/** A recording that waits for a Super Admin */
export interface VoiceToHear {
  id: string;
  name: string;
  seconds: number;
  createdAt: Date;
  business: { id: string; name: string; kind: BusinessKind; createdAt: Date };
}
