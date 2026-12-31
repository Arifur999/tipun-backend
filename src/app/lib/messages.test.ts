import { describe, expect, it } from "vitest";
import { smsText } from "./messages.js";

describe("smsText", () => {
  it("fits every message in one SMS", () => {
    const all = [smsText.code("bn", "123456"), smsText.alreadyHasAccount("bn"), smsText.passwordChanged("bn")];
    for (const text of all) expect(text.length).toBeLessThanOrEqual(70);
    for (const text of [smsText.code("en", "123456"), smsText.alreadyHasAccount("en"), smsText.passwordChanged("en")])
      expect(text.length).toBeLessThanOrEqual(160);
  });
});
