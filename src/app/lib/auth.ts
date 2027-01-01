import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { twoFactor } from "better-auth/plugins";
import { z } from "zod";
import { env } from "../../config/env.js";
import AppError from "../errorHelpers/AppError.js";
import type { Language } from "../../generated/prisma/client.js";
import { logger } from "../shared/logger.js";
import { PASSWORD_MAX, PASSWORD_MIN } from "../utils/password.js";
import { keyedHash } from "../utils/secrets.js";
import { inBackground } from "./background.js";
import { mail } from "./mail.js";
import { resetMail, smsText } from "./messages.js";
import { prisma } from "./prisma.js";
import { sms } from "./sms.js";
import { endOldTrust } from "./trust.js";

const DAY = 24 * 60 * 60;

/** Better Auth hides it when a code could not be sent. This carries the bad news from sendOTP back to sendLoginCode. */
const loginSms = new AsyncLocalStorage<{ failed: boolean }>();

/** Calls of our own inside Better Auth. They have no web address, so only our own code can reach them. */
const tipunPlugin = {
  id: "tipun",
  endpoints: {
    /** Logs a new customer in right after the mobile code was right. */
    startSessionAfterSignup: createAuthEndpoint.serverOnly({ method: "POST", body: z.object({ userId: z.string() }) }, async (ctx) => {
      const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
      if (!user) throw new APIError("NOT_FOUND");
      const session = await ctx.context.internalAdapter.createSession(user.id);
      await setSessionCookie(ctx, { session, user });
      return ctx.json({ success: true });
    }),
    /** Whose password was right a moment ago, while the code is still missing. */
    findHalfLoggedInUser: createAuthEndpoint.serverOnly({ method: "POST" }, async (ctx) => {
      const cookie = ctx.context.createAuthCookie("two_factor");
      const identifier = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
      const waiting = identifier ? await ctx.context.internalAdapter.findVerificationValue(identifier) : null;
      if (!waiting || waiting.expiresAt <= new Date()) throw new APIError("UNAUTHORIZED", { code: "INVALID_TWO_FACTOR_COOKIE" });
      return ctx.json({ userId: waiting.value });
    }),
    /** Whose password a reset link is for. */
    findResetUser: createAuthEndpoint.serverOnly({ method: "POST", body: z.object({ token: z.string() }) }, async (ctx) => {
      const link = await ctx.context.internalAdapter.findVerificationValue(`reset-password:${ctx.body.token}`);
      if (!link || link.expiresAt <= new Date()) throw new APIError("BAD_REQUEST", { code: "INVALID_TOKEN" });
      return ctx.json({ userId: link.value });
    }),
    /** The row that says this browser is remembered for this person, or null. The cookie is signed, and the row says whose it is. */
    findRememberedDevice: createAuthEndpoint.serverOnly({ method: "POST", body: z.object({ userId: z.string() }) }, async (ctx) => {
      const cookie = ctx.context.createAuthCookie("trust_device");
      const value = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
      const identifier = value ? value.split("!")[1] : undefined;
      const device = identifier?.startsWith("trust-device-") ? await ctx.context.internalAdapter.findVerificationValue(identifier) : null;
      const isTheirs = device?.value === ctx.body.userId && device.expiresAt > new Date();
      return ctx.json({ identifier: isTheirs ? device.identifier : null });
    }),
  },
};

/**
 * Better Auth keeps the passwords, sessions, login codes and remembered devices.
 * Its own web addresses are not mounted anywhere: every call goes through module/auth, which adds our limits and checks.
 */
export const auth = betterAuth({
  appName: "Tipun",
  baseURL: env.WEB_URL,
  secret: env.AUTH_SECRET,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  telemetry: { enabled: false },
  logger: { level: "error" },
  user: {
    additionalFields: {
      phone: { type: "string", input: false },
      role: { type: "string", input: false },
      status: { type: "string", input: false },
      language: { type: "string", input: false },
    },
  },
  emailAndPassword: {
    enabled: true,
    // Accounts are made in auth.signup.ts, after the mobile number is proven
    disableSignUp: true,
    minPasswordLength: PASSWORD_MIN,
    maxPasswordLength: PASSWORD_MAX,
    resetPasswordTokenExpiresIn: 15 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, token }) => {
      // Without a confirmed email there is only a stand-in made from the number, and no mailbox belongs to it
      if (!user.emailVerified) return;
      const { language } = user as unknown as { language: Language };
      const url = new URL(language === "en" ? "/en/reset-password" : "/reset-password", env.WEB_URL);
      // Behind the #, which a browser sends to no server, so the token is in no log
      url.hash = `token=${token}`;
      // Not awaited: waiting would answer slower for emails that have an account
      inBackground("Mail with a reset link", () => mail.send({ to: user.email, ...resetMail(language, url.toString()) }));
    },
    onPasswordReset: async ({ user }) => {
      await endOldTrust(user.id);
      await prisma.session.deleteMany({ where: { userId: user.id } });
      const { phone, language } = user as unknown as { phone: string; language: Language };
      inBackground("SMS about a new password", () => sms.send(phone, smsText.passwordChanged(language)));
    },
  },
  // A reset link is as good as a password, so the database holds only its hash
  verification: { storeIdentifier: { default: "plain", overrides: { "reset-password:": "hashed" } } },
  // A login lasts a week, then the password is asked again
  session: { expiresIn: 7 * DAY, disableSessionRefresh: true },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { status: true } });
          if (user?.status !== "ACTIVE") throw new APIError("FORBIDDEN", { code: "ACCOUNT_SUSPENDED" });
        },
      },
    },
  },
  plugins: [
    twoFactor({
      issuer: "Tipun",
      trustDeviceMaxAge: 30 * DAY,
      twoFactorCookieMaxAge: 10 * 60,
      accountLockout: { maxFailedAttempts: 5, durationSeconds: 15 * 60 },
      otpOptions: {
        period: 5,
        allowedAttempts: 5,
        storeOTP: { hash: async (code) => keyedHash(code) },
        sendOTP: async ({ user, otp }) => {
          const { phone, language } = user as unknown as { phone: string; language: Language };
          await sms.send(phone, smsText.code(language, otp)).catch((error) => {
            logger.error("Login SMS was not sent", error);
            const report = loginSms.getStore();
            if (report) report.failed = true;
          });
        },
      },
    }),
    tipunPlugin,
  ],
  advanced: {
    cookiePrefix: "tipun",
    useSecureCookies: env.NODE_ENV === "production",
    database: { generateId: false },
    ipAddress: { ipAddressHeaders: ["x-client-ip"] },
  },
});

/** Sends the login code to whoever these headers belong to, and says so when the SMS did not go out. */
export async function sendLoginCode(headers: Headers) {
  const report = { failed: false };
  await loginSms.run(report, () => auth.api.sendTwoFactorOTP({ headers }));
  if (report.failed) throw new AppError("SMS_NOT_SENT");
}
