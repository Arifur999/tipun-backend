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
  /** The link alone is almost one Bangla SMS, so this is the one that may take two. */
  teamInvite: (language: Language, url: string) =>
    language === "bn" ? `Tipun: আপনাকে একটা টিমে নেওয়া হয়েছে। ২ দিনের মধ্যে যোগ দিন: ${url}` : `Tipun: you are invited to a team. Join within 2 days: ${url}`,
  /** Someone wanted them in a team, but a number can have one account only */
  teamKnown: (language: Language) =>
    language === "bn"
      ? "Tipun: টিমে ডাক এসেছে, কিন্তু এই নম্বরে অ্যাকাউন্ট আছে। অন্যটা দিন।"
      : "Tipun: you were invited to a team, but this number already has an account. Give them another number of yours.",
  teamJoined: (language: Language, phone: string) =>
    language === "bn"
      ? `Tipun: ${phone} টিমে যোগ দিয়েছেন। ভুল হলে প্যানেলে বাদ দিন।`
      : `Tipun: ${phone} joined your team. If this is wrong, remove them in your panel.`,
  passwordChanged: (language: Language) =>
    language === "bn"
      ? "Tipun পাসওয়ার্ড বদলানো হয়েছে। আপনি না করলে এখনই জানান।"
      : "Your Tipun password was changed. If this was not you, contact us right away.",
  newLogin: (language: Language) =>
    language === "bn"
      ? "Tipun অ্যাকাউন্টে নতুন লগইন হয়েছে। আপনি না হলে পাসওয়ার্ড বদলান।"
      : "Someone just logged in to your Tipun account. If this was not you, change your password now.",
  appOn: (language: Language) =>
    language === "bn"
      ? "Tipun লগইনে এখন অ্যাপের কোড লাগবে। আপনি না করলে এখনই জানান।"
      : "Your Tipun login now asks for a code from your authenticator app. If this was not you, contact us right away.",
  appOff: (language: Language) =>
    language === "bn"
      ? "Tipun লগইনে অ্যাপের কোড বন্ধ হয়েছে। আপনি না করলে এখনই জানান।"
      : "Your Tipun login no longer asks for your authenticator app. If this was not you, contact us right away.",
  /** To the old number. Whoever reads it may be the real owner. */
  phoneLeft: (language: Language) =>
    language === "bn"
      ? "Tipun লগইনের নম্বর বদলানো হয়েছে। আপনি না চাইলে এখনই জানান।"
      : "Your Tipun login was moved to another number. If you did not ask for this, contact us right away.",
  phoneNew: (language: Language) => (language === "bn" ? "Tipun: এখন থেকে এই নম্বর দিয়ে লগইন করবেন।" : "Tipun: from now on you log in with this number."),
  /** With a reason the papers came back */
  kyc: (language: Language, reason: string | null) => {
    if (language === "bn") return reason ? `Tipun: কাগজে একটু সমস্যা আছে। ${reason}` : "Tipun: আপনার কাগজ ঠিক আছে। প্যানেলে গিয়ে কাজ শুরু করুন।";
    return reason ? `Tipun: there is a problem with your papers. ${reason}` : "Tipun: your papers are approved. You can go on in your panel.";
  },
  /** Its time was over before it could go out. It says nothing about why. */
  campaignLate: (language: Language) =>
    language === "bn"
      ? "Tipun: একটা ক্যাম্পেইন সময়মতো যায়নি। এখনো চাইলে প্যানেলে চালু করুন।"
      : "Tipun: a campaign did not go out in time and is paused. If you still want to send it, start it in your panel.",
  campaignRefused: (language: Language, reason: string) =>
    language === "bn" ? `Tipun: আপনার ক্যাম্পেইন পাঠানো হয়নি, টাকা ফেরত গেছে। ${reason}` : `Tipun: your campaign was not sent and the money is back. ${reason}`,
  /** With a reason we did not take the recording */
  voice: (language: Language, reason: string | null) => {
    if (language === "bn") return reason ? `Tipun: আপনার অডিওটা কলে ব্যবহার করা যাবে না। ${reason}` : "Tipun: আপনার অডিও ঠিক আছে। এখন কলে ব্যবহার করতে পারবেন।";
    return reason ? `Tipun: your recording cannot be used in calls. ${reason}` : "Tipun: your recording is approved. You can use it in calls now.";
  },
  /** Their SMS can now show their own name */
  senderOn: (language: Language, name: string) =>
    language === "bn" ? `Tipun: এখন ${name} নামে SMS পাঠাতে পারবেন।` : `Tipun: you can now send SMS under the name ${name}.`,
  /** To the owner, when something they or their software tried to send is not allowed */
  notAllowed: (language: Language) =>
    language === "bn"
      ? "Tipun: নিষেধ করা লেখা আটকেছি। আবার হলে অ্যাকাউন্ট ব্যান হতে পারে।"
      : "Tipun warning: we stopped a text that is not allowed. If it happens again, your account can be banned.",
  sendingHeld: (language: Language) =>
    language === "bn"
      ? "Tipun: বারবার নিষেধ করা লেখা দেওয়ায় আপনার পাঠানো বন্ধ করা হয়েছে।"
      : "Tipun: there were several tries to send texts that are not allowed, so sending is turned off for your account.",
  warned: (language: Language, reason: string) =>
    language === "bn"
      ? `Tipun সতর্কতা: ${reason} আবার হলে অ্যাকাউন্ট ব্যান হতে পারে।`
      : `Tipun warning: ${reason} If it happens again, your account can be banned.`,
  areaPriced: (language: Language) =>
    language === "bn" ? "Tipun: এলাকা ধরে পাঠানোর দাম দেওয়া হয়েছে। প্যানেলে দেখুন।" : "Tipun: your order by area has a price now. See it in your panel.",
  areaRefused: (language: Language, reason: string) =>
    language === "bn" ? `Tipun: এলাকা ধরে পাঠানোর অর্ডারটা নেওয়া গেল না। ${reason}` : `Tipun: we could not take your order by area. ${reason}`,
  areaDone: (language: Language, people: number) =>
    language === "bn" ? `Tipun: এলাকার অর্ডার শেষ, ${people} জনের কাছে গেছে।` : `Tipun: your order by area is done. It reached ${people} people.`,
  recharged: (language: Language, taka: string) =>
    language === "bn" ? `Tipun: আপনার ব্যালেন্সে ৳${taka} যোগ হয়েছে।` : `Tipun: BDT ${taka} was added to your balance.`,
  lowBalance: (language: Language, taka: string) =>
    language === "bn"
      ? `Tipun: ব্যালেন্সে আছে ৳${taka}। রিচার্জ করুন, নইলে পাঠানো থামবে।`
      : `Tipun: BDT ${taka} is left in your balance. Recharge, or your SMS and calls will stop.`,
  /** So nobody takes money out of an account without its owner hearing about it */
  payoutAsked: (language: Language, taka: string) =>
    language === "bn"
      ? `Tipun: ৳${taka} ফেরত চাওয়া হয়েছে। আপনি না করলে এখনই জানান।`
      : `Tipun: someone asked for BDT ${taka} of your balance back. If this was not you, contact us right away.`,
  payoutSent: (language: Language, taka: string) =>
    language === "bn" ? `Tipun: আপনার ৳${taka} ফেরত পাঠানো হয়েছে।` : `Tipun: we sent BDT ${taka} back to you.`,
  payoutRefused: (language: Language, reason: string) =>
    language === "bn"
      ? `Tipun: টাকা ফেরত পাঠানো যায়নি, আবার ব্যালেন্সে আছে। ${reason}`
      : `Tipun: we could not send your money back, it is in your balance again. ${reason}`,
  accountClosed: (language: Language, days: number) =>
    language === "bn"
      ? `Tipun: আপনার অ্যাকাউন্ট বন্ধ হয়েছে। ভুল হলে ${days} দিনের মধ্যে জানান।`
      : `Tipun: your account is closed. If this was a mistake, tell us within ${days} days.`,
  suspended: (language: Language, reason: string) =>
    language === "bn" ? `Tipun: আপনার অ্যাকাউন্ট বন্ধ করা হয়েছে। ${reason}` : `Tipun: your account was suspended. ${reason}`,
  allowedAgain: (language: Language) => (language === "bn" ? "Tipun: আপনার অ্যাকাউন্ট আবার চালু হয়েছে।" : "Tipun: your account works again. Please log in."),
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

export const phoneMail = (language: Language) =>
  language === "bn"
    ? { subject: "লগইনের নম্বর বদলানো হয়েছে", text: "আপনার অ্যাকাউন্টে এখন নতুন মোবাইল নম্বর দিয়ে লগইন করতে হবে।\n\nআপনি না চাইলে এখনই আমাদের জানান।" }
    : {
        subject: "Your login number was changed",
        text: "From now on you log in with your new mobile number.\n\nIf you did not ask for this, contact us right away.",
      };

export const resetMail = (language: Language, url: string) =>
  language === "bn"
    ? { subject: "নতুন পাসওয়ার্ড নিন", text: `এই লিংকে গিয়ে নতুন পাসওয়ার্ড দিন। লিংকটা ১৫ মিনিট চলবে।\n\n${url}\n\nআপনি না চাইলে কিছু করতে হবে না।` }
    : {
        subject: "Set a new password",
        text: `Open this link to set a new password. It works for 15 minutes.\n\n${url}\n\nIf you did not ask for this, you can ignore it.`,
      };

/** What can wait for a Super Admin, in the order it is listed */
const WORK: Record<Language, Record<Work, string>> = {
  bn: {
    watched: "সন্দেহজনক অ্যাকাউন্ট",
    kyc: "যাচাইয়ের কাগজ",
    campaigns: "আটকে থাকা ক্যাম্পেইন",
    voices: "কলের রেকর্ডিং",
    areas: "এলাকার অর্ডার",
    recharges: "মেলানো বাকি রিচার্জ",
    payouts: "ফেরত পাঠানো বাকি টাকা",
    owed: "টাকা রয়ে গেছে এমন বন্ধ অ্যাকাউন্ট",
  },
  en: {
    watched: "Accounts to look at",
    kyc: "Papers to check",
    campaigns: "Campaigns on hold",
    voices: "Recordings to hear",
    areas: "Orders by area",
    recharges: "Recharges to compare",
    payouts: "Money to send back",
    owed: "Closed accounts that hold money",
  },
};
export type Work = "watched" | "kyc" | "campaigns" | "voices" | "areas" | "recharges" | "payouts" | "owed";
export const WORK_KINDS = Object.keys(WORK.en) as Work[];

/** To a Super Admin. Only how much, never whose: a mailbox is not as well guarded as the panel. */
export function workMail(language: Language, waiting: Record<Work, number>, url: string) {
  const lines = WORK_KINDS.filter((kind) => waiting[kind] > 0).map(
    (kind) => `${WORK[language][kind]}: ${waiting[kind].toLocaleString(language === "bn" ? "bn-BD" : "en-US")}`,
  );
  const text = `${lines.join("\n")}\n\n${url}`;
  return { subject: language === "bn" ? "Tipun: কাজ অপেক্ষায় আছে" : "Tipun: work is waiting for you", text };
}

/** What we tell every customer. The words are ours, written by a Super Admin. */
export const newsMail = (language: Language, { title, text }: { title: string; text: string }) => ({
  subject: title,
  text: `${text}\n\n${language === "bn" ? "আপনার Tipun অ্যাকাউন্ট আছে বলে এই মেইল পেয়েছেন।" : "You get this mail because you have a Tipun account."}`,
});

/** To the old address, so a thief cannot quietly take an account over */
export const emailChangedMail = (language: Language, newEmail: string) =>
  language === "bn"
    ? {
        subject: "আপনার ইমেইল বদলানো হয়েছে",
        text: `আপনার Tipun অ্যাকাউন্টের ইমেইল এখন ${newEmail}। এই ঠিকানা দিয়ে আর লগইন করা যাবে না।\n\nআপনি না করলে এখনই আমাদের জানান।`,
      }
    : {
        subject: "Your email was changed",
        text: `Your Tipun account now uses ${newEmail}. This address no longer works for login.\n\nIf this was not you, contact us right away.`,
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
