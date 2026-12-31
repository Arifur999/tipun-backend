import { describe, expect, it } from "vitest";
import { isDaytime } from "./daytime.js";

describe("isDaytime", () => {
  it.each([
    ["2026-12-31T02:59:59Z", false],
    ["2026-12-31T03:00:00Z", true],
    ["2026-12-31T14:59:59Z", true],
    ["2026-12-31T15:00:00Z", false],
    ["2026-12-31T18:30:00Z", false],
  ])("%s in Bangladesh: %s", (time, open) => expect(isDaytime(new Date(time))).toBe(open));
});
