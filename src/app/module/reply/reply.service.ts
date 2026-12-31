import { env } from "../../../config/env.js";
import type { SmsReply } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { prisma } from "../../lib/prisma.js";
import { countTry, type Limit } from "../../lib/throttle.js";
import type { Visitor } from "../auth/auth.interface.js";

/** Counted per network. A whole office may open its links from one address. */
export const REPLY_LIMIT: Limit = { name: "reply", max: 120, minutes: 10 };

const DAYS_OPEN = 30;

export interface ReplyPage {
  /** Who sent the SMS */
  business: string;
  text: string;
  reply: SmsReply | null;
  stopped: boolean;
}

/** The SMS behind a link. Guessing links is slow, because every look counts. */
async function find(linkCode: string, visitor: Visitor) {
  await countTry(REPLY_LIMIT, visitor.network);
  const sms = await prisma.sms.findUnique({ where: { linkCode }, include: { business: { select: { name: true } } } });
  if (!sms) throw new AppError("NOT_FOUND");
  if (!sms.sentAt || sms.sentAt.getTime() < Date.now() - DAYS_OPEN * 86_400_000) throw new AppError("LINK_EXPIRED");
  return sms;
}

/** What someone sees who opens the link. Opening it answers nothing: phones and apps open links on their own to show a preview. */
async function get(linkCode: string, visitor: Visitor): Promise<ReplyPage> {
  const { businessId, phone, business, text, reply } = await find(linkCode, visitor);
  const stopped = await prisma.stoppedNumber.findUnique({ where: { businessId_phone: { businessId, phone } }, select: { id: true } });
  return { business: business.name, text: text.replace(`${env.WEB_URL}/r/${linkCode}`, "").trim(), reply, stopped: Boolean(stopped) };
}

/** People may change their mind. The last answer counts. */
async function answer(linkCode: string, reply: SmsReply, visitor: Visitor) {
  const { id } = await find(linkCode, visitor);
  await prisma.sms.update({ where: { id }, data: { reply, repliedAt: new Date() } });
}

/** No more campaigns from this customer. Only the person can undo it, so the customer cannot put them back. */
async function stop(linkCode: string, visitor: Visitor) {
  const { businessId, phone } = await find(linkCode, visitor);
  await prisma.stoppedNumber.upsert({
    where: { businessId_phone: { businessId, phone } },
    create: { businessId, phone, byThemself: true },
    update: { byThemself: true },
  });
}

async function allow(linkCode: string, visitor: Visitor) {
  const { businessId, phone } = await find(linkCode, visitor);
  await prisma.stoppedNumber.deleteMany({ where: { businessId, phone, byThemself: true } });
}

export const ReplyService = { get, answer, stop, allow };
