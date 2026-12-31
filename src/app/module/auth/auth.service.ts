import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { auth } from "../../lib/auth.js";
import { prisma } from "../../lib/prisma.js";
import { clearTries, countTry } from "../../lib/throttle.js";
import { isGuessable } from "../../utils/password.js";
import { maskPhone } from "../../utils/phone.js";
import { authHeaders, callAuth } from "./auth.better.js";
import type { LoginStep, Me, Visitor, WithCookies } from "./auth.interface.js";
import { LIMITS } from "./auth.limits.js";
import type { LoginInput } from "./auth.validation.js";

/** Better Auth hashes the password for this address as well, so an unknown number takes as long to refuse as a wrong password. */
const NOBODY = "nobody@tipun.invalid";

/** First step: the password. A remembered device is in right away, any other gets a code by SMS. */
async function login({ identifier, password }: LoginInput, visitor: Visitor): Promise<WithCookies<LoginStep>> {
  const here = `${identifier}|${visitor.ip}`;
  await countTry(LIMITS.loginByIp, visitor.ip);
  await countTry(LIMITS.loginHere, here);
  await countTry(LIMITS.loginAnywhere, identifier);

  const user = await prisma.user.findUnique({ where: identifier.startsWith("+") ? { phone: identifier } : { email: identifier } });
  const { response, cookies } = await callAuth(() =>
    auth.api.signInEmail({ body: { email: user?.email ?? NOBODY, password }, headers: authHeaders(visitor, { ignoreSession: true }), returnHeaders: true }),
  );
  if (!user) throw new AppError("WRONG_LOGIN");
  await Promise.all([clearTries(LIMITS.loginHere, here), clearTries(LIMITS.loginAnywhere, identifier)]);

  if (!("twoFactorRedirect" in response)) {
    await logActivity({ action: "login", userId: user.id, visitor });
    return { data: { step: "done" }, cookies };
  }
  await countTry(LIMITS.loginSms, user.phone);
  await callAuth(() => auth.api.sendTwoFactorOTP({ headers: authHeaders(visitor, { ignoreSession: true, add: cookies }), returnHeaders: true }));
  return { data: { step: "code", phone: maskPhone(user.phone) }, cookies };
}

/** Sends another code to someone whose password was right. */
async function resendLoginCode(visitor: Visitor) {
  const headers = authHeaders(visitor, { ignoreSession: true });
  const { response } = await callAuth(() => auth.api.findHalfLoggedInUser({ headers, returnHeaders: true }));
  const user = await prisma.user.findUnique({ where: { id: response.userId }, select: { phone: true } });
  if (!user) throw new AppError("STEP_EXPIRED");
  await countTry(LIMITS.loginSms, user.phone);
  await callAuth(() => auth.api.sendTwoFactorOTP({ headers, returnHeaders: true }));
}

/** Second step: the code. Five wrong ones lock the account for 15 minutes. */
async function finishLogin(code: string, rememberDevice: boolean, visitor: Visitor): Promise<WithCookies<null>> {
  await countTry(LIMITS.codeByIp, visitor.ip);
  const { response, cookies } = await callAuth(() =>
    auth.api.verifyTwoFactorOTP({ body: { code, trustDevice: rememberDevice }, headers: authHeaders(visitor, { ignoreSession: true }), returnHeaders: true }),
  );
  await logActivity({ action: "login", userId: response.user.id, visitor });
  return { data: null, cookies };
}

/** Whoever holds this session, read fresh from the database so a suspension works at once. */
async function whoIs(visitor: Visitor): Promise<Me | null> {
  const session = await auth.api.getSession({ headers: authHeaders(visitor) });
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id, status: "ACTIVE" },
    include: { memberships: { include: { business: true }, orderBy: { createdAt: "asc" }, take: 1 } },
  });
  if (!user) return null;
  const { id, name, email, phone, role, language, memberships } = user;
  const [first] = memberships;
  return {
    id,
    name,
    email,
    phone,
    role,
    language,
    business: first ? { id: first.business.id, name: first.business.name, kind: first.business.kind, role: first.role } : null,
  };
}

async function logout(visitor: Visitor): Promise<WithCookies<null>> {
  const me = await whoIs(visitor);
  const { cookies } = await callAuth(() => auth.api.signOut({ headers: authHeaders(visitor), returnHeaders: true }));
  if (me) await logActivity({ action: "logout", userId: me.id, businessId: me.business?.id, visitor });
  return { data: null, cookies };
}

/** Mails a link when the address has an account. The answer is the same when it has none. */
async function forgotPassword(email: string, visitor: Visitor) {
  await countTry(LIMITS.resetByIp, visitor.ip);
  await countTry(LIMITS.resetMail, email);
  await auth.api.requestPasswordReset({ body: { email }, headers: authHeaders(visitor) });
}

/** Sets the new password and logs every device out. */
async function resetPassword(token: string, password: string, visitor: Visitor) {
  await countTry(LIMITS.resetByIp, visitor.ip);
  const link = await prisma.verification.findFirst({ where: { identifier: `reset-password:${token}`, expiresAt: { gt: new Date() } } });
  const user = link && (await prisma.user.findUnique({ where: { id: link.value } }));
  if (!user) throw new AppError("LINK_EXPIRED");
  if (isGuessable(password, user)) throw new AppError("WEAK_PASSWORD");
  await callAuth(() => auth.api.resetPassword({ body: { token, newPassword: password }, headers: authHeaders(visitor), returnHeaders: true }));
  await logActivity({ action: "password.changed", userId: user.id, visitor });
}

export const AuthService = { login, resendLoginCode, finishLogin, whoIs, logout, forgotPassword, resetPassword };
