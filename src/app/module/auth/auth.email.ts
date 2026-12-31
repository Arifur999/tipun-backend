import { randomBytes } from "node:crypto";
import { Prisma, type Language } from "../../../generated/prisma/client.js";
import { env } from "../../../config/env.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { mail } from "../../lib/mail.js";
import { confirmMail, emailChangedMail } from "../../lib/messages.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import { logger } from "../../shared/logger.js";
import { keyedHash } from "../../utils/secrets.js";
import { requirePassword } from "../account/account.password.js";
import type { Me, Visitor } from "./auth.interface.js";
import { LIMITS } from "./auth.limits.js";

const LINK_HOURS = 24;

const identifierOf = (token: string) => `confirm-email:${keyedHash(token)}`;

/** Fills the email column until an address is confirmed. ".invalid" never exists, so no mail can go there. */
export const standInEmail = (phone: string) => `${phone.slice(1)}@phone.tipun.invalid`;

/**
 * Mails a link that proves the address belongs to this person. Before that it does not work for login or password links,
 * so nobody can use a stranger's address, and we never have to say whether an address already has an account.
 */
export async function sendConfirmMail(user: { id: string; pendingEmail: string; language: Language }) {
  const token = randomBytes(24).toString("base64url");
  // The address is part of the row: a link sent to an old address cannot confirm a newer one
  await prisma.verification.create({
    data: {
      identifier: identifierOf(token),
      value: JSON.stringify({ userId: user.id, email: user.pendingEmail }),
      expiresAt: new Date(Date.now() + LINK_HOURS * 60 * 60_000),
    },
  });
  const url = new URL(user.language === "en" ? "/en/confirm-email" : "/confirm-email", env.WEB_URL);
  url.searchParams.set("token", token);
  await mail.send({ to: user.pendingEmail, ...confirmMail(user.language, url.toString()) });
}

/** After sign up. The account works without it, so a mail that fails must not stop anyone: the panel can send it again. */
export const sendFirstConfirmMail = (user: Parameters<typeof sendConfirmMail>[0]) =>
  void sendConfirmMail(user).catch((error) => logger.error("Confirm mail was not sent", error));

async function resend(me: Me) {
  const pendingEmail = me.emailVerified ? me.newEmail : me.email;
  if (!pendingEmail) return;
  await countTry(LIMITS.confirmMail, me.id);
  await sendConfirmMail({ id: me.id, pendingEmail, language: me.language });
}

/**
 * Another address. A confirmed one stays in use until the link in the new mailbox was opened. Typing the current one drops the change,
 * and then no link is sent.
 */
async function change({ email, password }: { email: string; password: string }, me: Me, visitor: Visitor): Promise<{ sent: boolean }> {
  await requirePassword(password, me, visitor);
  if (me.emailVerified && email === me.email) {
    await prisma.user.update({ where: { id: me.id }, data: { pendingEmail: null } });
    return { sent: false };
  }
  await countTry(LIMITS.confirmMail, me.id);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: me.id }, data: { pendingEmail: email } });
    await logActivity({ action: "email.changed", userId: me.id, businessId: me.business?.id, visitor }, tx);
  });
  await sendConfirmMail({ id: me.id, pendingEmail: email, language: me.language });
  return { sent: true };
}

/** Links to set a new password that wait in the old mailbox stop working. */
const dropResetLinks = (tx: Tx, userId: string) =>
  tx.verification.deleteMany({
    where: { value: userId, NOT: [{ identifier: { startsWith: "trust-device-" } }, { identifier: { startsWith: "2fa-" } }] },
  });

async function confirm(token: string, visitor: Visitor) {
  await countTry(LIMITS.confirmByIp, visitor.network);
  const row = await prisma.verification.findFirst({ where: { identifier: identifierOf(token), expiresAt: { gt: new Date() } } });
  if (!row) throw new AppError("LINK_EXPIRED");
  const { userId, email } = JSON.parse(row.value) as { userId: string; email: string };

  const before = await prisma.user.findUnique({ where: { id: userId } });
  try {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: userId, pendingEmail: email, status: "ACTIVE" },
        data: { email, emailVerified: true, pendingEmail: null },
      });
      if (count === 0) throw new AppError("LINK_EXPIRED");
      await tx.verification.deleteMany({ where: { identifier: row.identifier } });
      await dropResetLinks(tx, userId);
      await logActivity({ action: "email.confirmed", userId, visitor }, tx);
    });
  } catch (error) {
    // Only the owner of the mailbox gets this far, so telling them is fine
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new AppError("EMAIL_TAKEN");
    throw error;
  }
  if (before?.emailVerified) inBackground("Telling the old mailbox", () => mail.send({ to: before.email, ...emailChangedMail(before.language, email) }));
}

export const EmailService = { resend, change, confirm };
