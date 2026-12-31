import type { Request } from "express";
import { z } from "zod";
import AppError from "../errorHelpers/AppError.js";

const PAGE_SIZE = 20;
const pageNumber = z.coerce.number().int().min(1).max(10_000).catch(1);

export interface Paging {
  page: number;
  take: number;
  skip: number;
}

/** ?page=2. Anything odd is the first page. */
export function readPaging(req: Request): Paging {
  const page = pageNumber.parse(req.query.page);
  return { page, take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE };
}

export const metaOf = ({ page, take }: Paging, total: number) => ({ page, limit: take, total, totalPage: Math.max(1, Math.ceil(total / take)) });

/** ?find=rahim, what someone looks for in a list. Without invisible signs, because the database refuses some of them. */
export const readFind = (req: Request) =>
  z
    .string()
    .max(60)
    .catch("")
    .parse(req.query.find)
    .replace(/\p{Cc}/gu, "")
    .trim();

/** For `contains`, where % and _ would otherwise stand for any letters. */
export const asTyped = (find: string) => find.replace(/[\\%_]/g, "\\$&");

/** ?tab=done, one of the tabs above a list. Anything odd is the first one. */
export const readTab = <T extends string>(req: Request, tabs: [T, ...T[]]) => z.enum(tabs).catch(tabs[0]).parse(req.query.tab);

/** An id in the address, in small letters like in the database. One that cannot exist is simply not found. */
export function readId(req: Request, name = "id") {
  const id = z.uuid().safeParse(req.params[name]);
  if (!id.success) throw new AppError("NOT_FOUND");
  return id.data.toLowerCase();
}
