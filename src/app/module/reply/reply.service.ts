import { env } from "../../../config/env.js";
import type { SmsReply } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { prisma } from "../../lib/prisma.js";
import { countTry, refuseIfFull, type Limit } from "../../lib/throttle.js";
import type { Visitor } from "../auth/auth.interface.js";
import { refOf } from "../sms/sms.ref.js";
import { tell } from "../webhook/webhook.events.js";

export const REPLY_LIMITS = {
  /** Links that do not exist, counted per network. Right ones are not counted: a phone company puts thousands of people behind one address. */
  wrong: { name: "reply:wrong", max: 60, minutes: 10 },
  /** So many wrong ones that it can only be a program that guesses. From then on right ones do not open either. */
  guessing: { name: "reply:wrong", max: 1000, minutes: 10 },
  /** Answers through one link */
  answer: { name: "reply:answer", max: 30, minutes: 10 },
} satisfies Record<string, Limit>;

const DAYS_OPEN = 30;

export interface ReplyPage {
  /** Who sent the SMS */
  business: string;
  text: string;
  reply: SmsReply | null;
  stopped: boolean;
}

/** The SMS behind a link. One the supplier never told us about may have arrived all the same, so its link works too. */
async function find(linkCode: string, visitor: Visitor) {
  await refuseIfFull(REPLY_LIMITS.guessing, visitor.network);
  const sms = await prisma.sms.findUnique({ where: { linkCode }, include: { business: { select: { name: true } } } });
  if (!sms) {
    await countTry(REPLY_LIMITS.wrong, visitor.network);
    throw new AppError("NOT_FOUND");
  }
  const leftAt = sms.sentAt ?? sms.claimedAt;
  if (!leftAt || leftAt.getTime() < Date.now() - DAYS_OPEN * 86_400_000) throw new AppError("LINK_EXPIRED");
  return sms;
}

/** What someone sees who opens the link. Opening it answers nothing: phones and apps open links on their own to show a preview. */
async function get(linkCode: string, visitor: Visitor): Promise<ReplyPage> {
  const { businessId, phone, business, text, reply } = await find(linkCode, visitor);
  const stopped = await prisma.stoppedNumber.findUnique({ where: { businessId_phone: { businessId, phone } }, select: { id: true } });
  return { business: business.name, text: text.replace(`${env.WEB_URL}/r/${linkCode}`, "").trim(), reply, stopped: Boolean(stopped) };
}

/** Finds the SMS for someone who pressed a button */
async function press(linkCode: string, visitor: Visitor) {
  const sms = await find(linkCode, visitor);
  await countTry(REPLY_LIMITS.answer, linkCode);
  return sms;
}

/** People may change their mind. The last answer counts. */
async function answer(linkCode: string, reply: SmsReply, visitor: Visitor) {
  const sms = await press(linkCode, visitor);
  await prisma.$transaction(async (tx) => {
    await tx.sms.update({ where: { id: sms.id }, data: { reply, repliedAt: new Date() } });
    await tell(tx, sms.businessId, "sms.reply", { id: refOf("sms", sms), to: sms.phone.slice(3), answer: reply.toLowerCase() });
  });
}

/** No more campaigns from this customer. Only the person can undo it, so the customer cannot put them back. */
async function stop(linkCode: string, visitor: Visitor) {
  const { businessId, phone } = await press(linkCode, visitor);
  await prisma.stoppedNumber.upsert({
    where: { businessId_phone: { businessId, phone } },
    create: { businessId, phone, byThemself: true },
    update: { byThemself: true },
  });
}

async function allow(linkCode: string, visitor: Visitor) {
  const { businessId, phone } = await press(linkCode, visitor);
  await prisma.stoppedNumber.deleteMany({ where: { businessId, phone, byThemself: true } });
}

export const ReplyService = { get, answer, stop, allow };
