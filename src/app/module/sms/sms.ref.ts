import AppError from "../../errorHelpers/AppError.js";

type Kind = "sms" | "otp" | "call";

/** How our own API names something: sms_01a2cae8... or sms_test_01a2cae8... */
export const refOf = (kind: Kind, { id, isTest }: { id: string; isTest: boolean }) => `${kind}_${isTest ? "test_" : ""}${id.replaceAll("-", "")}`;

/** The id behind such a name. One that cannot exist is simply not found. */
export function readRef(kind: Kind, ref: string) {
  const [, hex] = /^(?:test_)?([0-9a-f]{32})$/.exec(ref.startsWith(`${kind}_`) ? ref.slice(kind.length + 1) : "") ?? [];
  if (!hex) throw new AppError("NOT_FOUND");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
