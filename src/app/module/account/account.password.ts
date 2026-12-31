import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { auth } from "../../lib/auth.js";
import { smsText } from "../../lib/messages.js";
import { inBackground } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { clearTries, countTry } from "../../lib/throttle.js";
import { isGuessable } from "../../utils/password.js";
import { authHeaders, callAuth } from "../auth/auth.better.js";
import type { Me, Visitor, WithCookies } from "../auth/auth.interface.js";
import { ACCOUNT_LIMITS } from "./account.limits.js";
import type { NewPasswordInput } from "./account.validation.js";

/** Asks for the password again, so an open browser alone is not enough to change something important. */
export async function requirePassword(password: string, me: Me, visitor: Visitor) {
  await countTry(ACCOUNT_LIMITS.password, me.id);
  await callAuth(() => auth.api.verifyPassword({ body: { password }, headers: authHeaders(visitor), returnHeaders: true }));
  await clearTries(ACCOUNT_LIMITS.password, me.id);
}

/** Sets a new password and logs every other device out. This browser gets a new login. */
export async function changePassword({ password, newPassword }: NewPasswordInput, me: Me, visitor: Visitor): Promise<WithCookies<null>> {
  if (isGuessable(newPassword, me)) throw new AppError("WEAK_PASSWORD");
  await requirePassword(password, me, visitor);
  const change = { currentPassword: password, newPassword, revokeOtherSessions: true };
  const { cookies } = await callAuth(() => auth.api.changePassword({ body: change, headers: authHeaders(visitor), returnHeaders: true }));
  // Whatever was started with the old password ends here too: remembered devices, half-finished logins and reset links
  await prisma.verification.deleteMany({ where: { value: me.id } });
  await logActivity({ action: "password.changed", userId: me.id, businessId: me.business?.id, visitor });
  inBackground("Telling about a new password", () => sms.send(me.phone, smsText.passwordChanged(me.language)));
  return { data: null, cookies };
}
