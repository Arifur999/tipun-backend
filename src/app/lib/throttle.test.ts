import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { prisma } from "./prisma.js";
import { clearTries, countTry, networkOf, type Limit } from "./throttle.js";

const limit = (): Limit => ({ name: `test:${randomUUID()}`, max: 3, minutes: 1 });
const allowed = async (tries: Promise<unknown>[]) => (await Promise.allSettled(tries)).filter((result) => result.status === "fulfilled").length;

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

describe("networkOf", () => {
  it.each([
    ["203.0.113.9", "203.0.113.9"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:DB8:1:2::9", "2001:db8:1:2"],
    ["2001:0db8:0001:0002::", "2001:db8:1:2"],
    ["2001:db8::1", "2001:db8:0:0"],
    ["::ffff:203.0.113.9", "203.0.113.9"],
    ["::1", "0:0:0:0"],
    ["unknown", "unknown"],
  ])("reads %s as %s", (ip, network) => {
    expect(networkOf(ip)).toBe(network);
  });
});
