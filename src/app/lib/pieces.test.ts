import { expect, it } from "vitest";
import { inPieces } from "./pieces.js";

it("gives back everything in order, and lets others have a turn in between", async () => {
  const items = Array.from({ length: 250 }, (_, n) => n);
  const [seen, turns]: [number[], number[]] = [[], []];
  for await (const piece of inPieces(items)) {
    seen.push(...piece);
    setImmediate(() => turns.push(seen.length));
  }
  expect(seen).toEqual(items);
  expect(turns).toEqual([100, 200]);
});
