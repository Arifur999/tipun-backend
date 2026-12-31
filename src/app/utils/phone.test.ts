import { describe, expect, it } from "vitest";
import { maskPhone, normalizePhone } from "./phone.js";

describe("normalizePhone", () => {
  it.each(["01712345678", "+8801712345678", "8801712345678", "01712-345 678", "০১৭১২৩৪৫৬৭৮"])("reads %s", (input) => {
    expect(normalizePhone(input)).toBe("+8801712345678");
  });

  it.each(["", "0171234567", "017123456789", "01212345678", "+14155550123", "01712345678; drop", "name@shop.com"])("refuses %s", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe("maskPhone", () => {
  it("shows only the start and the end", () => {
    expect(maskPhone("+8801712345678")).toBe("017•••••678");
  });
});
