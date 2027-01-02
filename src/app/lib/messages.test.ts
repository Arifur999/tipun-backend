import { describe, expect, it } from "vitest";
import type { Language } from "../../generated/prisma/client.js";
import { smsText } from "./messages.js";

describe("smsText", () => {
  it("fits every message in one SMS", () => {
    const { code, alreadyHasAccount, passwordChanged, newLogin, appOn, appOff, recharged, voice, allowedAgain, notAllowed, sendingHeld, areaPriced } = smsText;
    const { phoneLeft, phoneNew, areaDone, payoutAsked, payoutSent, accountClosed, lowBalance, campaignLate, teamKnown, teamJoined } = smsText;
    const filled = [(language: Language) => code(language, "123456"), (language: Language) => recharged(language, "100,000.00")];
    filled.push(
      (language: Language) => voice(language, null),
      (language: Language) => areaDone(language, 1_000_000),
      (language: Language) => payoutAsked(language, "100000.00"),
      (language: Language) => lowBalance(language, "99999.99"),
      (language: Language) => payoutSent(language, "100000.00"),
      (language: Language) => accountClosed(language, 30),
      (language: Language) => teamJoined(language, "017•••••678"),
    );
    const all = [
      ...filled,
      alreadyHasAccount,
      passwordChanged,
      newLogin,
      appOn,
      appOff,
      allowedAgain,
      notAllowed,
      sendingHeld,
      areaPriced,
      campaignLate,
      phoneLeft,
      phoneNew,
      teamKnown,
    ];
    for (const write of all) expect(write("bn").length).toBeLessThanOrEqual(70);
    for (const write of all) expect(write("en").length).toBeLessThanOrEqual(160);
  });
});
