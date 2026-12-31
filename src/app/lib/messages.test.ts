import { describe, expect, it } from "vitest";
import type { Language } from "../../generated/prisma/client.js";
import { smsText } from "./messages.js";

describe("smsText", () => {
  it("fits every message in one SMS", () => {
    const { code, alreadyHasAccount, passwordChanged, newLogin, appOn, appOff } = smsText;
    const all = [(language: Language) => code(language, "123456"), alreadyHasAccount, passwordChanged, newLogin, appOn, appOff];
    for (const write of all) expect(write("bn").length).toBeLessThanOrEqual(70);
    for (const write of all) expect(write("en").length).toBeLessThanOrEqual(160);
  });
});
