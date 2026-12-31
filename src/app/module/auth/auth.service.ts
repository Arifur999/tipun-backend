import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { auth, sendLoginCode } from "../../lib/auth.js";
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

/** Sends the login code, unless it could not be used or this number already got too many today. */
async function sendCode(user: { phone: string; twoFactor: { lockedUntil: Date | null } | null }, headers: Headers) {
  const lockedUntil = user.twoFactor?.lockedUntil?.getTime() ?? 0;
  if (lockedUntil > Date.now()) throw new AppError("ACCOUNT_LOCKED", Math.ceil((lockedUntil - Date.now()) / 1000));
  await countTry(LIMITS.loginSms, user.phone);
  await countTry(LIMITS.loginSmsPerDay, user.phone);
  await sendLoginCode(headers);
}

/** First step: the password. A remembered device is in right away, any other gets a code by SMS. */
async function login({ identifier, password }: LoginInput, visitor: Visitor): Promise<WithCookies<LoginStep>> {
  await countTry(LIMITS.loginByIp, visitor.network);
  const headers = authHeaders(visitor, { ignoreSession: true });
  const user = await prisma.user.findUnique({
    where: identifier.startsWith("+") ? { phone: identifier } : { email: identifier },
    include: { twoFactor: true },
  });

  // Counted per person, so the number and the email of one account share the same tries
  const who = user?.id ?? identifier;
  const here = `${who}|${visitor.network}`;
  await countTry(LIMITS.loginHere, here);
  const { remembered } = await auth.api.isRememberedDevice({ body: { userId: user?.id ?? "" }, headers });
  // A stranger who guesses from everywhere fills this one up. The owner's own devices do not have to wait for it.
  if (!remembered) await countTry(LIMITS.loginAnywhere, who);

  const { response, cookies } = await callAuth(() => auth.api.signInEmail({ body: { email: user?.email ?? NOBODY, password }, headers, returnHeaders: true }));
  if (!user) throw new AppError("WRONG_LOGIN");
  await Promise.all([clearTries(LIMITS.loginHere, here), clearTries(LIMITS.loginAnywhere, who)]);

  if (!("twoFactorRedirect" in response)) {
    await logActivity({ action: "login", userId: user.id, visitor });
    return { data: { step: "done" }, cookies };
  }
  await sendCode(user, authHeaders(visitor, { ignoreSession: true, add: cookies }));
  return { data: { step: "code", phone: maskPhone(user.phone) }, cookies };
}

const findHalfLoggedIn = async (headers: Headers) => (await callAuth(() => auth.api.findHalfLoggedInUser({ headers, returnHeaders: true }))).response.userId;

/** Sends another code to someone whose password was right. */
async function resendLoginCode(visitor: Visitor) {
  const headers = authHeaders(visitor, { ignoreSession: true });
  const user = await prisma.user.findUnique({ where: { id: await findHalfLoggedIn(headers) }, include: { twoFactor: true } });
  if (!user) throw new AppError("STEP_EXPIRED");
  await sendCode(user, headers);
}

/** Second step: the code. Five wrong ones lock the account for 15 minutes. */
async function finishLogin(code: string, rememberDevice: boolean, visitor: Visitor): Promise<WithCookies<null>> {
  await countTry(LIMITS.codeByIp, visitor.network);
  const headers = authHeaders(visitor, { ignoreSession: true });
  const userId = await findHalfLoggedIn(headers);
  // Better Auth counts wrong codes as well, but only after it has checked them. This one also holds when many arrive at once.
  await countTry(LIMITS.loginCode, userId);
  const { cookies } = await callAuth(() => auth.api.verifyTwoFactorOTP({ body: { code, trustDevice: rememberDevice }, headers, returnHeaders: true }));
  await clearTries(LIMITS.loginCode, userId);
  await logActivity({ action: "login", userId, visitor });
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
  const { id, name, phone, role, language, emailVerified, memberships } = user;
  const email = user.pendingEmail ?? user.email;
  const [first] = memberships;
  return {
    id,
    name,
    email,
    emailVerified,
    phone,
    role,
    language,
    business: first ? { id: first.business.id, name: first.business.name, kind: first.business.kind, level: first.business.level, role: first.role } : null,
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
  await countTry(LIMITS.resetByIp, visitor.network);
  await countTry(LIMITS.resetMail, email);
  await auth.api.requestPasswordReset({ body: { email }, headers: authHeaders(visitor) });
}

/** Whoever used up the tries or the login SMS with the old password should not keep the owner waiting. */
const forgetTries = (user: { id: string; phone: string }, visitor: Visitor) =>
  Promise.all([
    clearTries(LIMITS.loginAnywhere, user.id),
    clearTries(LIMITS.loginHere, `${user.id}|${visitor.network}`),
    clearTries(LIMITS.loginSms, user.phone),
    clearTries(LIMITS.loginSmsPerDay, user.phone),
    clearTries(LIMITS.loginCode, user.id),
    prisma.twoFactor.updateMany({ where: { userId: user.id }, data: { lockedUntil: null, failedVerificationCount: 0 } }),
  ]);

/** Sets the new password and logs every device out. */
async function resetPassword(token: string, password: string, visitor: Visitor) {
  await countTry(LIMITS.resetByIp, visitor.network);
  const { response } = await callAuth(() => auth.api.findResetUser({ body: { token }, headers: authHeaders(visitor), returnHeaders: true }));
  const user = await prisma.user.findUnique({ where: { id: response.userId } });
  if (!user) throw new AppError("LINK_EXPIRED");
  if (isGuessable(password, user)) throw new AppError("WEAK_PASSWORD");
  await callAuth(() => auth.api.resetPassword({ body: { token, newPassword: password }, headers: authHeaders(visitor), returnHeaders: true }));
  await forgetTries(user, visitor);
  await logActivity({ action: "password.changed", userId: user.id, visitor });
}

export const AuthService = { login, resendLoginCode, finishLogin, whoIs, logout, forgotPassword, resetPassword };
