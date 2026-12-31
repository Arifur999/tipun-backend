import type { KycCheck } from "../../../generated/prisma/client.js";
import { seal, unseal } from "../../utils/seal.js";
import type { KycDetails } from "./kyc.interface.js";

const about = (checkId: string) => `kyc:${checkId}`;

export const sealDetails = (checkId: string, details: KycDetails[keyof KycDetails]) => seal(JSON.stringify(details), about(checkId));

/** What the customer typed for this step, or null when nothing was handed in yet */
export const openDetails = <S extends keyof KycDetails>(check: KycCheck | undefined) =>
  check?.details ? (JSON.parse(unseal(check.details, about(check.id))) as KycDetails[S]) : null;
