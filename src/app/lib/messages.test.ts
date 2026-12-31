import { describe, expect, it } from "vitest";
import type { Language } from "../../generated/prisma/client.js";
import { smsText } from "./messages.js";

describe("smsText", () => {
  it("fits every message in one SMS", () => {
    const { code, alreadyHasAccount, passwordChanged, newLogin, appOn, appOff, recharged, voice, allowedAgain, notAllowed, sendingHeld, areaPriced, areaDone } =
      smsText;
    const filled = [(language: Language) => code(language, "123456"), (language: Language) => recharged(language, "100,000.00")];
    filled.push(
      (language: Language) => voice(language, null),
      (language: Language) => areaDone(language, 1_000_000),
    );
    const all = [...filled, alreadyHasAccount, passwordChanged, newLogin, appOn, appOff, allowedAgain, notAllowed, sendingHeld, areaPriced];
    for (const write of all) expect(write("bn").length).toBeLessThanOrEqual(70);
    for (const write of all) expect(write("en").length).toBeLessThanOrEqual(160);
  });
});
