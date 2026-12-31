import type { KycStep, Language } from "../../generated/prisma/client.js";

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
  /** With a reason the papers came back */
  kyc: (language: Language, reason: string | null) => {
    if (language === "bn") return reason ? `Tipun: কাগজে একটু সমস্যা আছে। ${reason}` : "Tipun: আপনার কাগজ ঠিক আছে। প্যানেলে গিয়ে কাজ শুরু করুন।";
    return reason ? `Tipun: there is a problem with your papers. ${reason}` : "Tipun: your papers are approved. You can go on in your panel.";
  },
};

const STEP_NAMES: Record<Language, Record<KycStep, string>> = {
  bn: { IDENTITY: "NID", PAPERS: "ব্যবসার কাগজ" },
  en: { IDENTITY: "NID", PAPERS: "business papers" },
};

export function kycMail(language: Language, step: KycStep, reason: string | null) {
  const name = STEP_NAMES[language][step];
  if (language === "bn")
    return reason
      ? { subject: `${name} আবার জমা দিন`, text: `${reason}\n\nঠিক করে প্যানেলের “পরিচয় যাচাই” পেজ থেকে আবার জমা দিন।` }
      : { subject: `${name} যাচাই হয়েছে`, text: "সব ঠিক আছে। এখন কী কী খুলেছে, প্যানেলের “পরিচয় যাচাই” পেজে দেখুন।" };
  return reason
    ? { subject: `Please send your ${name} again`, text: `${reason}\n\nYou can change it on the “Identity check” page in your panel and hand it in again.` }
    : { subject: `Your ${name} passed the check`, text: "Everything is fine. The “Identity check” page in your panel shows what is open for you now." };
}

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
