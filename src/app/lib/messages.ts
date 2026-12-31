import type { Language } from "../../generated/prisma/client.js";

/** Every SMS we send ourselves. A Bangla one has to stay within 70 characters to cost one SMS. */
export const smsText = {
  code: (language: Language, code: string) =>
    language === "bn"
      ? `Tipun কোড ${code}। মেয়াদ ৫ মিনিট। কাউকে বলবেন না।`
      : `Your Tipun code is ${code}. It works for 5 minutes. Do not share it with anyone.`,
  /** From a customer to one of their own people */
  otp: (language: Language, brand: string, code: string) =>
    language === "bn"
      ? `${brand} কোড ${code}। মেয়াদ ৫ মিনিট। কাউকে বলবেন না।`
      : `Your ${brand} code is ${code}. It works for 5 minutes. Do not share it with anyone.`,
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

export const confirmMail = (language: Language, url: string) =>
  language === "bn"
    ? {
        subject: "ইমেইল নিশ্চিত করুন",
        text: `Tipun অ্যাকাউন্টে এই ইমেইল দেওয়া হয়েছে। আপনি দিয়ে থাকলে লিংকে গিয়ে নিশ্চিত করুন। লিংকটা ২৪ ঘণ্টা চলবে।\n\n${url}\n\nআপনি না দিয়ে থাকলে কিছু করতে হবে না।`,
      }
    : {
        subject: "Confirm your email",
        text: `This email was entered for a Tipun account. If that was you, open this link to confirm it. It works for 24 hours.\n\n${url}\n\nIf it was not you, you can ignore this.`,
      };
