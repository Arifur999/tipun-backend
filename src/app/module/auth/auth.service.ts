import type { UserRole } from "../../../generated/prisma/enums.js";
import AppError, { type ErrorCode } from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { auth, sendLoginCode } from "../../lib/auth.js";
import { inBackground } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { clearTries, countTry } from "../../lib/throttle.js";
import { isGuessable } from "../../utils/password.js";
import { maskPhone } from "../../utils/phone.js";
import { authHeaders, callAuth } from "./auth.better.js";
import { useAppCode } from "./auth.app.js";
import type { Login, LoginStep, Me, Visitor, WithCookies } from "./auth.interface.js";
import { LIMITS } from "./auth.limits.js";
import type { LoginInput } from "./auth.validation.js";

/** Better Auth hashes the password for this address as well, so an unknown number takes as long to refuse as a wrong password. */
const NOBODY = "nobody@tipun.invalid";

const isCode = (error: unknown, code: ErrorCode) => error instanceof AppError && error.code === code;

type Lock = { lockedUntil: Date | null } | null;

function refuseIfLocked(twoFactor: Lock) {
  const left = (twoFactor?.lockedUntil?.getTime() ?? 0) - Date.now();
  if (left > 0) throw new AppError("ACCOUNT_LOCKED", Math.ceil(left / 1000));
}

/** Sends the login code, unless it could not be used or this number already got too many today. */
async function sendCode(user: { phone: string; twoFactor: Lock }, headers: Headers) {
  refuseIfLocked(user.twoFactor);
  await countTry(LIMITS.loginSms, user.phone);
  await countTry(LIMITS.loginSmsPerDay, user.phone);
  await sendLoginCode(headers);
}

/** Whoever can see every customer needs a code at every login. */
const provesEveryTime = ({ role }: { role: UserRole }) => role === "SUPER_ADMIN";

/** First step: the password. A remembered device is in right away. Any other needs a code: from the authenticator app when there is one, else by SMS. */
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
  const tries = await countTry(LIMITS.loginHere, here);
  const remembered = await auth.api.findRememberedDevice({ body: { userId: user?.id ?? "" }, headers });
  // A stranger who guesses from everywhere fills this one up. The owner's own devices do not have to wait for it, and neither does a
  // Super Admin with the right password: nobody may shut out the one who can stop an attack, and their password alone opens nothing.
  const full = remembered.identifier
    ? null
    : await countTry(LIMITS.loginAnywhere, who).then(
        () => null,
        (error: unknown) => error,
      );
  const email = full && !(user && provesEveryTime(user)) ? NOBODY : (user?.email ?? NOBODY);

  const { response, cookies } = await callAuth(() => auth.api.signInEmail({ body: { email, password }, headers, returnHeaders: true })).catch(
    (error: unknown) => {
      // Everyone who waits gets this answer, and after the same work, so it does not show whose number belongs to a Super Admin
      if (full) throw full;
      // After the answer, so it takes no longer than for a number nobody has
      if (user && tries === LIMITS.loginHere.max && isCode(error, "WRONG_LOGIN"))
        inBackground("Noting a blocked login", () => logActivity({ action: "login.blocked", userId: user.id, visitor }));
      throw error;
    },
  );
  if (!user) throw new AppError("WRONG_LOGIN");
  await Promise.all([clearTries(LIMITS.loginHere, here), clearTries(LIMITS.loginAnywhere, who)]);

  if (!("twoFactorRedirect" in response)) {
    await logActivity({ action: "login", userId: user.id, visitor });
    return { data: { step: "done" }, cookies };
  }
  const everyTime = provesEveryTime(user) && { everyTime: true };
  if (user.twoFactor?.verified) {
    refuseIfLocked(user.twoFactor);
    return { data: { step: "app", ...everyTime }, cookies };
  }
  await sendCode(user, authHeaders(visitor, { ignoreSession: true, add: cookies }));
  return { data: { step: "code", phone: maskPhone(user.phone), ...everyTime }, cookies };
}

/** Whose password was right a moment ago */
async function findHalfLoggedIn(headers: Headers) {
  const { response } = await callAuth(() => auth.api.findHalfLoggedInUser({ headers, returnHeaders: true }));
  const user = await prisma.user.findUnique({ where: { id: response.userId }, include: { twoFactor: true } });
  if (!user) throw new AppError("STEP_EXPIRED");
  return user;
}

/** Sends another code to someone whose password was right. Never next to the app: then a stolen SIM card would be enough again. */
async function resendLoginCode(visitor: Visitor) {
  await countTry(LIMITS.codeByIp, visitor.network);
  const headers = authHeaders(visitor, { ignoreSession: true });
  const user = await findHalfLoggedIn(headers);
  if (user.twoFactor?.verified) throw new AppError("NOT_ALLOWED");
  await sendCode(user, headers);
}

/** Checks the code of the second step, from the app or from the SMS. */
const checkSecondStep = (user: { id: string; twoFactor: { verified: boolean } | null }, code: string, trustDevice: boolean, headers: Headers) =>
  user.twoFactor?.verified
    ? useAppCode(user.id, code, { headers, trustDevice })
    : callAuth(() => auth.api.verifyTwoFactorOTP({ body: { code, trustDevice }, headers, returnHeaders: true }));

/** Second step: the code. Five wrong ones lock the account for 15 minutes. */
async function finishLogin(code: string, rememberDevice: boolean, visitor: Visitor): Promise<WithCookies<null>> {
  await countTry(LIMITS.codeByIp, visitor.network);
  const headers = authHeaders(visitor, { ignoreSession: true });
  const user = await findHalfLoggedIn(headers);
  // Better Auth counts wrong codes as well, but only after it has checked them. This one also holds when many arrive at once.
  const tries = await countTry(LIMITS.loginCode, user.id);
  const mayRemember = rememberDevice && !provesEveryTime(user);
  const { cookies } = await checkSecondStep(user, code, mayRemember, headers).catch(async (error: unknown) => {
    // Whoever this was knows the password
    if (tries === LIMITS.loginCode.max && isCode(error, "WRONG_CODE")) await logActivity({ action: "login.code_blocked", userId: user.id, visitor });
    throw error;
  });
  await clearTries(LIMITS.loginCode, user.id);
  await logActivity({ action: "login", userId: user.id, visitor });
  // Without the app the code already came by SMS, so then the owner knows
  if (user.twoFactor?.verified) inBackground("Telling about a new login", () => sms.send(user.phone, smsText.newLogin(user.language)));
  return { data: null, cookies };
}

/** Whoever holds this session, read fresh from the database so a suspension works at once. */
async function whoIs(visitor: Visitor): Promise<Login | null> {
  const session = await auth.api.getSession({ headers: authHeaders(visitor) });
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id, status: "ACTIVE" },
    include: { memberships: { include: { business: true }, orderBy: { createdAt: "asc" }, take: 1 }, twoFactor: { select: { verified: true } } },
  });
  if (!user) return null;
  const { id, name, phone, role, language, emailVerified, pendingEmail, memberships, twoFactor } = user;
  const [first] = memberships;
  const me: Me = {
    id,
    name,
    email: emailVerified ? user.email : (pendingEmail ?? user.email),
    emailVerified,
    newEmail: emailVerified ? pendingEmail : null,
    phone,
    role,
    language,
    appOn: twoFactor?.verified ?? false,
    business: first
      ? {
          id: first.business.id,
          name: first.business.name,
          kind: first.business.kind,
          level: first.business.level,
          role: first.role,
          maySend: first.role === "OWNER" || first.maySend,
          senderName: first.business.senderName,
        }
      : null,
  };
  return { me, sessionId: session.session.id };
}

async function logout(visitor: Visitor): Promise<WithCookies<null>> {
  const login = await whoIs(visitor);
  const { cookies } = await callAuth(() => auth.api.signOut({ headers: authHeaders(visitor), returnHeaders: true }));
  if (login) await logActivity({ action: "logout", userId: login.me.id, businessId: login.me.business?.id, visitor });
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
