import { randomBytes } from "node:crypto";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { auth } from "../../lib/auth.js";
import { inBackground } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { clearTries, countTry } from "../../lib/throttle.js";
import { endLoginSteps } from "../../lib/trust.js";
import { authHeaders, callAuth } from "../auth/auth.better.js";
import type { Login, Me, Visitor } from "../auth/auth.interface.js";
import { useAppCode, useOnce } from "../auth/auth.app.js";
import type { AppSetup } from "./account.interface.js";
import { ACCOUNT_LIMITS } from "./account.limits.js";
import { requirePassword } from "./account.password.js";
import type { WithCodeInput } from "./account.validation.js";

/** Better Auth writes the email next to the secret. Ours may be a stand-in, so the app shows the mobile number. */
function urlFor(phone: string, secret: string) {
  const query = new URLSearchParams({ secret, issuer: "Tipun" });
  return `otpauth://totp/Tipun:${phone.slice(3)}?${query}`;
}

/** Makes a secret for the app. Login asks for the app only after its first code was right. */
async function start({ password }: { password: string }, me: Me, visitor: Visitor): Promise<AppSetup> {
  await requirePassword(password, me, visitor);
  const { response } = await callAuth(() =>
    auth.api.enableTwoFactor({ body: { password, method: "totp" }, headers: authHeaders(visitor), returnHeaders: true }),
  );
  if (!("totpURI" in response)) throw new Error("Better Auth made no secret for the app");
  const secret = new URL(response.totpURI).searchParams.get("secret") ?? "";
  return { url: urlFor(me.phone, secret), secret, backupCodes: response.backupCodes };
}

/** The first code from the app is right, so from now on login asks for the app and no longer sends an SMS. */
async function confirm({ code }: { code: string }, { me, sessionId }: Login, visitor: Visitor) {
  const row = await prisma.twoFactor.findUniqueOrThrow({ where: { userId: me.id } });
  if (row.verified) throw new AppError("APP_ALREADY_ON");
  // Without this, someone who never saw a secret could start guessing one
  if (!row.backupCodes) throw new AppError("STEP_EXPIRED");
  await countTry(ACCOUNT_LIMITS.code, me.id);
  await useOnce(me.id, code);
  await callAuth(() => auth.api.verifyTOTP({ body: { code }, headers: authHeaders(visitor), returnHeaders: true }));
  // Devices that were remembered or logged in after a code by SMS have never seen the app
  await endLoginSteps(me.id);
  await prisma.session.deleteMany({ where: { userId: me.id, id: { not: sessionId } } });
  await clearTries(ACCOUNT_LIMITS.code, me.id);
  await logActivity({ action: "app.on", userId: me.id, businessId: me.business?.id, visitor });
  inBackground("Telling about the app", () => sms.send(me.phone, smsText.appOn(me.language)));
}

/** Both, because a thief with an open browser and the password would otherwise just turn the app off. */
async function requireBoth({ password, code }: WithCodeInput, me: Me, visitor: Visitor) {
  const row = await prisma.twoFactor.findUniqueOrThrow({ where: { userId: me.id } });
  if (!row.verified) throw new AppError("STEP_EXPIRED");
  await requirePassword(password, me, visitor);
  await countTry(ACCOUNT_LIMITS.code, me.id);
  await useAppCode(me.id, code, { headers: authHeaders(visitor) });
  await clearTries(ACCOUNT_LIMITS.code, me.id);
}

/** Back to codes by SMS. The row stays, because it also counts wrong codes. */
export const forgetApp = (userId: string, db: Tx = prisma) =>
  db.twoFactor.update({ where: { userId }, data: { verified: false, secret: randomBytes(32).toString("hex"), backupCodes: "" } });

async function turnOff(input: WithCodeInput, me: Me, visitor: Visitor) {
  await requireBoth(input, me, visitor);
  await forgetApp(me.id);
  await logActivity({ action: "app.off", userId: me.id, businessId: me.business?.id, visitor });
  inBackground("Telling about the app", () => sms.send(me.phone, smsText.appOff(me.language)));
}

/** Ten new codes. The old ones stop working. */
async function newBackupCodes(input: WithCodeInput, me: Me, visitor: Visitor) {
  await requireBoth(input, me, visitor);
  const { password } = input;
  const { response } = await callAuth(() => auth.api.generateBackupCodes({ body: { password }, headers: authHeaders(visitor), returnHeaders: true }));
  await logActivity({ action: "app.new_codes", userId: me.id, businessId: me.business?.id, visitor });
  return response.backupCodes;
}

export const AppService = { start, confirm, turnOff, newBackupCodes };
