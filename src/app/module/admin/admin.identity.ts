import { Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { mail } from "../../lib/mail.js";
import { phoneMail, smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { countTry } from "../../lib/throttle.js";
import { logOutEverywhere } from "../../lib/trust.js";
import { requirePassword } from "../account/account.password.js";
import { sendConfirmMail, standInEmail } from "../auth/auth.email.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { findCustomer } from "./admin.customers.js";
import { ADMIN_LIMITS } from "./admin.limits.js";
import type { EmailInput, NameInput, PhoneInput } from "./admin.validation.js";

/** Nobody can log in to a closed or suspended account, so there is nothing to correct before it is open again. */
const OPEN = { suspendedAt: null };

/**
 * For someone who lost their SIM card. Whoever talks us into this gets the login codes, so the old number and the email hear about it,
 * every device is logged out, and the log keeps how we made sure who it was. The password is still needed to log in.
 */
async function changePhone(id: string, { phone, reason, password }: PhoneInput, admin: Me, visitor: Visitor) {
  const { owner } = await findCustomer(id);
  await countTry(ADMIN_LIMITS.change, admin.id);
  await requirePassword(password, admin, visitor);
  // Without a confirmed email this holds an address made from the number, which a new account with the old number needs
  const email = owner.emailVerified ? owner.email : standInEmail(phone);
  await prisma
    .$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: {
          id: owner.id,
          emailVerified: owner.emailVerified,
          AND: [{ phone: owner.phone }, { phone: { not: phone } }],
          memberships: { some: { businessId: id, business: OPEN } },
        },
        data: { phone, email },
      });
      if (count === 0) throw new AppError("ALREADY_DONE");
      await logOutEverywhere(owner.id, tx);
      await logActivity({ action: "phone.changed", userId: admin.id, businessId: id, note: `${owner.phone} > ${phone}: ${reason}`, visitor }, tx);
    })
    .catch((error) => {
      const isTaken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      throw isTaken ? new AppError("PHONE_TAKEN") : error;
    });
  const { language } = owner;
  inBackground("SMS to the old number", () => sms.send(owner.phone, smsText.phoneLeft(language)));
  inBackground("SMS to the new number", () => sms.send(phone, smsText.phoneNew(language)));
  if (owner.emailVerified) inBackground("Mail about a new number", () => mail.send({ to: owner.email, ...phoneMail(language) }));
}

/**
 * For someone who typed a wrong address at sign up and then forgot the password: only a confirmed one gets a link for a new password.
 * It works once the link in that mailbox was opened, and until then the one they had stays.
 */
async function changeEmail(id: string, { email, reason, password }: EmailInput, admin: Me, visitor: Visitor) {
  const { owner } = await findCustomer(id);
  await countTry(ADMIN_LIMITS.change, admin.id);
  await requirePassword(password, admin, visitor);
  if (owner.emailVerified && owner.email === email) throw new AppError("ALREADY_DONE");
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: { id: owner.id, memberships: { some: { businessId: id, business: OPEN } } },
      data: { pendingEmail: email },
    });
    if (count === 0) throw new AppError("ALREADY_DONE");
    await logActivity({ action: "email.changed", userId: admin.id, businessId: id, note: reason, visitor }, tx);
  });
  inBackground("A confirm mail", () => sendConfirmMail({ id: owner.id, pendingEmail: email, language: owner.language }));
}

/** People who get an SMS with a link see this name, and codes carry it, so only one of us can change it. */
async function changeName(id: string, { name, password }: NameInput, admin: Me, visitor: Visitor) {
  const { business, owner } = await findCustomer(id);
  await requirePassword(password, admin, visitor);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.business.updateMany({ where: { id, ...OPEN, AND: [{ name: business.name }, { name: { not: name } }] }, data: { name } });
    if (count === 0) throw new AppError("ALREADY_DONE");
    // Someone who signs up gets the name of the business
    await tx.user.updateMany({ where: { id: owner.id, name: business.name }, data: { name } });
    await logActivity({ action: "name.changed", userId: admin.id, businessId: id, note: `${business.name} > ${name}`, visitor }, tx);
  });
}

export const IdentityService = { changePhone, changeEmail, changeName };
