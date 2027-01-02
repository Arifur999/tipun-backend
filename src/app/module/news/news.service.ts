import type { News, Prisma } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { prisma } from "../../lib/prisma.js";
import type { Me } from "../auth/auth.interface.js";
import type { NewsView } from "./news.interface.js";

/** More than this at the top of every page would hide the page itself */
const MAX_SHOWN = 3;

export const running = (now = new Date()) => ({ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }) satisfies Prisma.NewsWhereInput;

export const viewOf = ({ id, titleBn, textBn, titleEn, textEn, createdAt }: News): NewsView => ({
  id,
  bn: { title: titleBn, text: textBn },
  en: titleEn && textEn ? { title: titleEn, text: textEn } : null,
  createdAt,
});

/** What this person has not closed yet, newest first */
async function open(me: Me) {
  const news = await prisma.news.findMany({
    where: { ...running(), closed: { none: { userId: me.id } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_SHOWN,
  });
  return news.map(viewOf);
}

async function close(id: string, me: Me) {
  if ((await prisma.news.count({ where: { id } })) === 0) throw new AppError("NOT_FOUND");
  await prisma.newsClosed.createMany({ data: { newsId: id, userId: me.id }, skipDuplicates: true });
}

export const NewsService = { open, close };
