import { describe, expect, it } from "vitest";
import { isGuessable } from "./password.js";

const own = { phone: "+8801712345678", email: "nusrat@shop.com" };

describe("isGuessable", () => {
  it.each(["aaaaaaaaaaaa", "abababababab", "012345678901", "Password1234", "password123456", "01712345678ab", "nusrat123456", "Bangladesh2026"])(
    "refuses %s",
    (password) => {
      expect(isGuessable(password, own)).toBe(true);
    },
  );

  it.each(["rickshaw-mango-7-river", "আমার সোনার বাংলা ৭১", "vK2!mQ9zLp4#xT"])("accepts %s", (password) => {
    expect(isGuessable(password, own)).toBe(false);
  });
});
