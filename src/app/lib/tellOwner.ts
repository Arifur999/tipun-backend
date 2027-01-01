import type { Language } from "../../generated/prisma/client.js";
import { inBackground } from "./background.js";
import { prisma } from "./prisma.js";
import { sms } from "./sms.js";

/** An SMS to the owner of a business, sent after the answer. Nobody gets one for an account that was erased. */
export async function tellOwner(businessId: string, about: string, write: (language: Language) => string) {
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  if (user.oldPhone) return;
  inBackground(about, () => sms.send(user.phone, write(user.language)));
}
