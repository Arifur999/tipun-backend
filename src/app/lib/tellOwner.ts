import type { Language } from "../../generated/prisma/client.js";
import { inBackground } from "./background.js";
import { prisma } from "./prisma.js";
import { sms, SmsBusy } from "./sms.js";

/**
 * An SMS to the owner of a business, sent after the answer. Nobody gets one for an account that was erased.
 * `onBusy` is for one that has to come later when the supplier had no time for it. One that was refused, or maybe went out, is not
 * sent again, or someone could get the same SMS all day.
 */
export async function tellOwner(businessId: string, about: string, write: (language: Language) => string, onBusy?: () => Promise<unknown>) {
  const { user } = await prisma.businessMember.findFirstOrThrow({ where: { businessId, role: "OWNER" }, include: { user: true } });
  if (user.oldPhone) return;
  inBackground(about, async () => {
    try {
      await sms.send(user.phone, write(user.language));
    } catch (error) {
      if (error instanceof SmsBusy) await onBusy?.();
      throw error;
    }
  });
}
