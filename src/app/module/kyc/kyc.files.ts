import type { KycFileKind, KycStep } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import type { Tx } from "../../lib/prisma.js";
import { sealBytes, unsealBytes } from "../../utils/seal.js";

/** What has to be there before a step can be handed in */
export const NEEDED: Record<KycStep, KycFileKind[]> = {
  IDENTITY: ["NID_FRONT", "NID_BACK", "SELFIE"],
  PAPERS: ["TRADE_LICENSE", "TIN", "LETTER"],
};
const EXTRA: Record<KycStep, KycFileKind[]> = { IDENTITY: [], PAPERS: ["OWNER_NID"] };

export const belongsTo = (step: KycStep, kind: KycFileKind) => [...NEEDED[step], ...EXTRA[step]].includes(kind);

const START_OF = {
  "image/jpeg": Buffer.from([0xff, 0xd8, 0xff]),
  "image/png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "application/pdf": Buffer.from("%PDF-"),
};
export type FileType = keyof typeof START_OF;
export const FILE_TYPES = Object.keys(START_OF) as FileType[];

/** Looks at the file itself, because its name and type can say anything. A photo of a person has to be a photo. */
export function readType(data: Buffer, kind: KycFileKind): FileType {
  const type = FILE_TYPES.find((one) => data.subarray(0, START_OF[one].length).equals(START_OF[one]));
  if (!type || (kind === "SELFIE" && type === "application/pdf")) throw new AppError("FILE_NOT_RIGHT");
  return type;
}

const about = (checkId: string, kind: KycFileKind) => `kyc-file:${checkId}:${kind}`;

/** Puts a file in the place of an earlier one of the same kind. It is stored encrypted. */
export async function putFile(tx: Tx, checkId: string, kind: KycFileKind, data: Buffer) {
  const file = { type: readType(data, kind), data: new Uint8Array(sealBytes(data, about(checkId, kind))) };
  await tx.kycFile.upsert({ where: { checkId_kind: { checkId, kind } }, create: { checkId, kind, ...file }, update: { ...file, createdAt: new Date() } });
}

export async function openFile(tx: Tx, checkId: string, kind: KycFileKind) {
  const file = await tx.kycFile.findUnique({ where: { checkId_kind: { checkId, kind } } });
  if (!file) throw new AppError("NOT_FOUND");
  return { type: file.type, data: unsealBytes(Buffer.from(file.data), about(checkId, kind)) };
}
