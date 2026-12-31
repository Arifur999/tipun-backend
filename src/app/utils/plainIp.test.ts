import { expect, it } from "vitest";
import { plainIp } from "./plainIp.js";

it("takes the disguise off an IPv4 address and leaves the rest", () => {
  expect(plainIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
  expect(plainIp("::FFFF:203.0.113.9")).toBe("203.0.113.9");
  for (const ip of ["203.0.113.9", "2001:db8::1", "::ffff:7f00:1", "unknown"]) expect(plainIp(ip)).toBe(ip);
});
