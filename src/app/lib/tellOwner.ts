import type { Language } from "../../generated/prisma/client.js";
import { inBackground } from "./background.js";
import { prisma } from "./prisma.js";
import { sms } from "./sms.js";

/**
 * An SMS to the owner of a business, sent after the answer. Nobody gets one for an account that was erased.
 * `onFail` is for an SMS that has to come later when it did not go out now.
 */
export async function tellOwner(businessId: string, about: string, write: (language: Language) => string, onFail?: () => Promise<unknown>) {
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  if (user.oldPhone) return;
  inBackground(about, async () => {
    try {
      await sms.send(user.phone, write(user.language));
    } catch (error) {
      await onFail?.();
      throw error;
    }
  });
}
