import type { Browser } from "./website.js";

/** Every line of a list. Tests share one database, so the line a test needs can be on any page. */
export async function everyPage<T>(admin: Browser, path: string) {
  const all: T[] = [];
  for (let page = 1, last = 1; page <= last; page++) {
    const { data, meta } = (await admin.read(`${path}${path.includes("?") ? "&" : "?"}page=${page}`)).body as { data: T[]; meta: { totalPage: number } };
    all.push(...data);
    last = meta.totalPage;
  }
  return all;
}
