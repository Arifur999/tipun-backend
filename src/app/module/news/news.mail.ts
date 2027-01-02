import { mail } from "../../lib/mail.js";
import { newsMail } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../shared/logger.js";
import { running, viewOf } from "./news.service.js";

/** One round takes this many, so a slow mail supplier holds up nothing else */
const A_ROUND = 20;

/**
 * Brings a notice to the owner of every open account who has confirmed an email, a few in every round.
 * They are taken on before anything goes out. If the server stops right then, these few get no mail, which is better than two.
 */
export async function mailNews(now = new Date()) {
  const news = await prisma.news.findFirst({ where: { byMail: true, mailedAt: null, ...running(now) }, orderBy: { createdAt: "asc" } });
  if (!news) return;
  const { id, mailCursor } = news;
  const owners = await prisma.user.findMany({
    where: {
      ...(mailCursor && { id: { gt: mailCursor } }),
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
      memberships: { some: { role: "OWNER", business: { suspendedAt: null } } },
    },
    select: { id: true, email: true, language: true },
    orderBy: { id: "asc" },
    take: A_ROUND,
  });
  const last = owners.at(-1);
  // Another copy of the API may be doing the same right now, and only one of them gets to send. It may also have been ended meanwhile.
  const { count } = await prisma.news.updateMany({
    where: { id, mailCursor, ...running() },
    data: last ? { mailCursor: last.id, mails: { increment: owners.length } } : { mailedAt: now },
  });
  if (count === 0) return;
  const { bn, en } = viewOf(news);
  const send = ({ email, language }: (typeof owners)[number]) => mail.send({ to: email, ...newsMail(language, (language === "en" && en) || bn) });
  const sent = await Promise.allSettled(owners.map(send));
  const failed = sent.filter(({ status }) => status === "rejected").length;
  if (failed > 0) logger.error(`${failed} mails about the notice ${id} did not go out`);
}
