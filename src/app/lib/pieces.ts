import { setImmediate } from "node:timers/promises";

const PIECE = 100;

/** A long list in small pieces, with a short stop in between: while one customer starts a big campaign, everyone else gets an answer too. */
export async function* inPieces<T>(items: T[]) {
  for (let from = 0; from < items.length; from += PIECE) {
    if (from > 0) await setImmediate();
    yield items.slice(from, from + PIECE);
  }
}
