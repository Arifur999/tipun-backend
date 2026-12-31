import { auth } from "../../lib/auth.js";
import { countTry, type Limit } from "../../lib/throttle.js";
import { callAuth } from "./auth.better.js";

const ONCE: Limit = { name: "app:code", max: 1, minutes: 3, reason: "WRONG_CODE" };

/** A code from the app works for about a minute. Whoever sees it over a shoulder must not be able to use it once more. */
export const useOnce = (userId: string, code: string) => countTry(ONCE, `${userId}|${code}`);

const isFromApp = (code: string) => /^\d{6}$/.test(code);

/** Checks a code from the authenticator app, or uses up one of the backup codes. Logs in when these headers belong to a half-finished login. */
export async function useAppCode(userId: string, code: string, { headers, trustDevice }: { headers: Headers; trustDevice?: boolean }) {
  if (!isFromApp(code)) return callAuth(() => auth.api.verifyBackupCode({ body: { code, trustDevice }, headers, returnHeaders: true }));
  await useOnce(userId, code);
  return callAuth(() => auth.api.verifyTOTP({ body: { code, trustDevice }, headers, returnHeaders: true }));
}
