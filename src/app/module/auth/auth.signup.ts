import { randomBytes } from "node:crypto";
import { Prisma, type Language } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { auth } from "../../lib/auth.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { countTry, isFull } from "../../lib/throttle.js";
import { logger } from "../../shared/logger.js";
import { isGuessable } from "../../utils/password.js";
import { keyedHash, makeCode, sameText } from "../../utils/secrets.js";
import { authHeaders, callAuth } from "./auth.better.js";
import { sendFirstConfirmMail, standInEmail } from "./auth.email.js";
import type { SignupStarted, Visitor, WithCookies } from "./auth.interface.js";
import { LIMITS } from "./auth.limits.js";
import type { SignupInput } from "./auth.validation.js";

const CODE_MINUTES = 5;
const REQUEST_MINUTES = 30;
const MAX_ATTEMPTS = 5;

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const hashCode = (phone: string, code: string) => keyedHash(`signup:${phone}:${code}`);

/** Nobody has proven anything yet, so these SMS are counted per network, per number, and for all strangers together. */
async function countSms(phone: string, visitor: Visitor) {
  await countTry(LIMITS.signupSmsByIp, visitor.network);
  await countTry(LIMITS.signupSmsByIpPerDay, visitor.network);
  await countTry(LIMITS.signupSmsHere, `${phone}|${visitor.network}`);
  await countTry(LIMITS.signupSmsPerDay, phone);
  try {
    await countTry(LIMITS.strangerSmsPerHour, "all");
    await countTry(LIMITS.strangerSmsPerDay, "all");
  } catch (error) {
    logger.error("Sign up SMS stopped: the ceiling for all strangers together is reached. Someone may be running up the bill.");
    throw error;
  }
}

/** Whether nobody can open an account right now, so a Super Admin hears about it */
export const signupsAreFull = async () => (await isFull(LIMITS.strangerSmsPerHour, "all")) || (await isFull(LIMITS.strangerSmsPerDay, "all"));

async function sendSms(phone: string, text: string) {
  try {
    await sms.send(phone, text);
  } catch (error) {
    logger.error("Sign up SMS was not sent", error);
    throw new AppError("SMS_NOT_SENT");
  }
}

/** Sends the code, or a reminder to log in when the number already has an account. The website cannot tell which one it was. */
const smsFor = (code: string | null, language: Language) => (code ? smsText.code(language, code) : smsText.alreadyHasAccount(language));

/**
 * Keeps the form aside and sends a code to the phone. Nothing is an account yet.
 * The answer is the same for a new and a known number, so this form cannot be used to find out who our customers are.
 */
async function start(input: SignupInput, visitor: Visitor): Promise<SignupStarted> {
  const { kind, businessName, phone, email, password, language } = input;
  if (isGuessable(password, { phone, email })) throw new AppError("WEAK_PASSWORD");
  await countSms(phone, visitor);

  const { password: hasher } = await auth.$context;
  const [known, passwordHash] = await Promise.all([prisma.user.findUnique({ where: { phone }, select: { id: true } }), hasher.hash(password)]);
  const code = known ? null : makeCode();

  const request = await prisma.signupRequest.create({
    data: {
      kind,
      businessName,
      phone,
      email,
      language,
      passwordHash,
      codeHash: code && hashCode(phone, code),
      codeExpiresAt: inMinutes(CODE_MINUTES),
      expiresAt: inMinutes(REQUEST_MINUTES),
    },
  });
  await sendSms(phone, smsFor(code, language));
  return { signupId: request.id };
}

/** Sends a new code. The old one stops working. */
async function resend(signupId: string, visitor: Visitor) {
  const request = await prisma.signupRequest.findUnique({ where: { id: signupId } });
  if (!request || request.expiresAt <= new Date()) throw new AppError("STEP_EXPIRED");
  await countSms(request.phone, visitor);

  const code = request.codeHash ? makeCode() : null;
  await prisma.signupRequest.update({
    where: { id: signupId },
    data: { codeHash: code && hashCode(request.phone, code), codeExpiresAt: inMinutes(CODE_MINUTES), attempts: 0 },
  });
  await sendSms(request.phone, smsFor(code, request.language));
}

/** Uses up one of the five tries, in one statement, so guesses sent at the same moment are all counted. */
async function takeAttempt(signupId: string) {
  const now = new Date();
  const { count } = await prisma.signupRequest.updateMany({
    where: { id: signupId, attempts: { lt: MAX_ATTEMPTS }, codeExpiresAt: { gt: now }, expiresAt: { gt: now } },
    data: { attempts: { increment: 1 } },
  });
  if (count === 0) throw new AppError("CODE_EXPIRED");
  return prisma.signupRequest.findUniqueOrThrow({ where: { id: signupId } });
}

/** The code is right: makes the login, the business and their link together, or none of them. */
async function finish(signupId: string, code: string, visitor: Visitor): Promise<WithCookies<null>> {
  await countTry(LIMITS.codeByIp, visitor.network);
  const request = await takeAttempt(signupId);
  if (!request.codeHash || !sameText(request.codeHash, hashCode(request.phone, code))) throw new AppError("WRONG_CODE");

  const { phone, email, businessName, kind, language, passwordHash } = request;
  const userId = await prisma
    .$transaction(async (tx) => {
      const used = await tx.signupRequest.deleteMany({ where: { id: signupId } });
      if (used.count === 0) throw new AppError("CODE_EXPIRED");

      const user = await tx.user.create({
        data: {
          name: businessName,
          email: standInEmail(phone),
          pendingEmail: email,
          phone,
          language,
          // Better Auth counts wrong login codes on this row. The secret is a placeholder until an authenticator app is set up.
          twoFactor: { create: { secret: randomBytes(32).toString("hex"), backupCodes: "" } },
        },
      });
      await tx.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
      const business = await tx.business.create({ data: { name: businessName, kind, members: { create: { userId: user.id, role: "OWNER" } } } });
      await logActivity({ action: "account.created", userId: user.id, businessId: business.id, visitor }, tx);
      return user.id;
    })
    .catch((error) => {
      const isTaken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      throw isTaken ? new AppError("PHONE_TAKEN") : error;
    });

  sendFirstConfirmMail({ id: userId, pendingEmail: email, language });

  const headers = authHeaders(visitor, { ignoreSession: true });
  const { cookies } = await callAuth(() => auth.api.startSessionAfterSignup({ body: { userId }, headers, returnHeaders: true }));
  return { data: null, cookies };
}

export const SignupService = { start, resend, finish };
