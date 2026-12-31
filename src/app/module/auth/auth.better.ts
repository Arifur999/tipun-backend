import { isAPIError } from "better-auth/api";
import AppError, { type ErrorCode } from "../../errorHelpers/AppError.js";
import type { Visitor } from "./auth.interface.js";

/** What Better Auth says, and what we call it */
const REASONS: Record<string, ErrorCode> = {
  INVALID_EMAIL_OR_PASSWORD: "WRONG_LOGIN",
  ACCOUNT_SUSPENDED: "ACCOUNT_SUSPENDED",
  INVALID_PASSWORD: "WRONG_PASSWORD",
  INVALID_CODE: "WRONG_CODE",
  INVALID_BACKUP_CODE: "WRONG_CODE",
  TOTP_ALREADY_ENABLED: "APP_ALREADY_ON",
  OTP_HAS_EXPIRED: "CODE_EXPIRED",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "CODE_EXPIRED",
  ACCOUNT_TEMPORARILY_LOCKED: "ACCOUNT_LOCKED",
  INVALID_TWO_FACTOR_COOKIE: "STEP_EXPIRED",
  INVALID_TOKEN: "LINK_EXPIRED",
  PASSWORD_TOO_SHORT: "WEAK_PASSWORD",
  PASSWORD_TOO_LONG: "WEAK_PASSWORD",
  // It has no code of its own for a backup code that someone else used up at the same moment
  CONFLICT: "WRONG_CODE",
};

/** Runs one Better Auth call and gives back its answer and cookies, or one of our own errors. */
export async function callAuth<T>(call: () => Promise<{ headers: Headers; response: T }>) {
  try {
    const { headers, response } = await call();
    return { response, cookies: headers.getSetCookie() };
  } catch (error) {
    const code = isAPIError(error) ? REASONS[String(error.body?.code ?? error.status)] : undefined;
    throw code ? new AppError(code) : error;
  }
}

const isSessionCookie = (pair: string) => /^\s*(?:__Secure-)?tipun\.session_/.test(pair);

/** The headers Better Auth reads: who is asking and with which cookies. */
export function authHeaders(visitor: Visitor, options: { ignoreSession?: boolean; add?: string[] } = {}) {
  const sent = visitor.cookie.split(";").filter((pair) => pair.trim() && !(options.ignoreSession && isSessionCookie(pair)));
  const added = (options.add ?? []).map((cookie) => cookie.split(";")[0] ?? "").filter((pair) => !pair.endsWith("="));
  const names = new Set(added.map((pair) => pair.split("=")[0]?.trim()));
  const kept = sent.filter((pair) => !names.has(pair.split("=")[0]?.trim()));
  return new Headers({ cookie: [...kept, ...added].map((pair) => pair.trim()).join("; "), "user-agent": visitor.userAgent, "x-client-ip": visitor.ip });
}
