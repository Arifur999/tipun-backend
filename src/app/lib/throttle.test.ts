import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { prisma } from "./prisma.js";
import { clearTries, countTry, type Limit } from "./throttle.js";

const limit = (): Limit => ({ name: `test:${randomUUID()}`, max: 3, minutes: 1 });
const allowed = async (tries: Promise<void>[]) => (await Promise.allSettled(tries)).filter((result) => result.status === "fulfilled").length;

describe("countTry", () => {
  it("lets exactly the allowed number through, also at the same moment", async () => {
    const one = limit();
    expect(await allowed(Array.from({ length: 20 }, () => countTry(one, "a")))).toBe(3);
    expect(await allowed([countTry(one, "b")])).toBe(1);
  });

  it("starts again when the window is over or the tries are cleared", async () => {
    const one = limit();
    await allowed(Array.from({ length: 4 }, () => countTry(one, "a")));
    await prisma.throttle.updateMany({ where: { key: { startsWith: one.name } }, data: { resetAt: new Date(Date.now() - 1000) } });
    expect(await allowed(Array.from({ length: 4 }, () => countTry(one, "a")))).toBe(3);
    await clearTries(one, "a");
    expect(await allowed([countTry(one, "a")])).toBe(1);
  });

  it("does not store who it was", async () => {
    const one = limit();
    await countTry(one, "+8801712345678");
    const row = await prisma.throttle.findFirstOrThrow({ where: { key: { startsWith: one.name } } });
    expect(row.key).not.toContain("01712345678");
  });
});
