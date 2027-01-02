import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { prisma } from "../../lib/prisma.js";
import { countTry } from "../../lib/throttle.js";
import type { Paging } from "../../shared/paging.js";
import { requirePassword } from "../account/account.password.js";
import { ADMIN_LIMITS } from "../admin/admin.limits.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import type { NewsDetail } from "./news.interface.js";
import { running, viewOf } from "./news.service.js";
import type { NewsInput } from "./news.validation.js";

async function list({ take, skip }: Paging) {
  const [rows, total] = await Promise.all([prisma.news.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }), prisma.news.count()]);
  const news = rows.map((row): NewsDetail => ({
    ...viewOf(row),
    endsAt: row.endsAt,
    mail: row.byMail ? { sent: row.mails, isDone: row.mailedAt !== null } : null,
  }));
  return { news, total };
}

/** Every customer sees it from now on. What a round in `server.ts` sends by mail cannot be taken back, so this needs the password. */
async function add({ id, bn, en, endsAt, byMail, password }: NewsInput, admin: Me, visitor: Visitor) {
  await countTry(ADMIN_LIMITS.change, admin.id);
  await requirePassword(password, admin, visitor);
  await prisma.$transaction(async (tx) => {
    const words = { titleBn: bn.title, textBn: bn.text, titleEn: en?.title, textEn: en?.text };
    const { count } = await tx.news.createMany({ data: { id, ...words, endsAt, byMail }, skipDuplicates: true });
    if (count > 0) await logActivity({ action: "news.added", userId: admin.id, note: bn.title, visitor }, tx);
  });
}

/** Nobody sees it any more, and mails that have not gone out yet stay here. */
const end = (id: string, admin: Me, visitor: Visitor) =>
  prisma.$transaction(async (tx) => {
    const [ended] = await tx.news.updateManyAndReturn({ where: { id, ...running() }, data: { endsAt: new Date() } });
    if (!ended) throw new AppError((await tx.news.count({ where: { id } })) > 0 ? "ALREADY_DONE" : "NOT_FOUND");
    await logActivity({ action: "news.ended", userId: admin.id, note: ended.titleBn, visitor }, tx);
  });

export const NewsAdmin = { list, add, end };
