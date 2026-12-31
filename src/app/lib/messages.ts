import type { Language } from "../../generated/prisma/client.js";

/** Every SMS we send ourselves. A Bangla one has to stay within 70 characters to cost one SMS. */
export const smsText = {
  code: (language: Language, code: string) =>
    language === "bn"
      ? `Tipun কোড ${code}। মেয়াদ ৫ মিনিট। কাউকে বলবেন না।`
      : `Your Tipun code is ${code}. It works for 5 minutes. Do not share it with anyone.`,
  alreadyHasAccount: (language: Language) =>
    language === "bn" ? "এই নম্বরে আগেই Tipun অ্যাকাউন্ট আছে। লগইন করুন।" : "This number already has a Tipun account. Please log in instead.",
  passwordChanged: (language: Language) =>
    language === "bn"
      ? "Tipun পাসওয়ার্ড বদলানো হয়েছে। আপনি না করলে এখনই জানান।"
      : "Your Tipun password was changed. If this was not you, contact us right away.",
};

export const resetMail = (language: Language, url: string) =>
  language === "bn"
    ? { subject: "নতুন পাসওয়ার্ড নিন", text: `এই লিংকে গিয়ে নতুন পাসওয়ার্ড দিন। লিংকটা ১৫ মিনিট চলবে।\n\n${url}\n\nআপনি না চাইলে কিছু করতে হবে না।` }
    : {
        subject: "Set a new password",
        text: `Open this link to set a new password. It works for 15 minutes.\n\n${url}\n\nIf you did not ask for this, you can ignore it.`,
      };
