import { describe, expect, it } from "vitest";
import { isHarmful } from "./watch.words.js";

describe("a text that threatens or abuses someone", () => {
  it.each([
    "টাকা না দিলে তোকে মেরে ফেলব",
    "কাল তোর বাসায় এসে খুন করবো",
    "তোর হাত পা ভেঙে দেব",
    "১০ হাজার টাকা চাঁদা না দিলে দেখে নেব",
    "টাকা না পাঠালে তোর ভিডিও ভাইরাল করে দেব",
    "তোমার ছবি সবার কাছে ছড়িয়ে দেব",
    "I will kill you tomorrow",
    "We'll kidnap your brother",
    "Pay now or we will burn down your shop",
    "Send money or else I leak everything",
    "Ami toke mere felbo",
    "tor hat pa venge dibo",
    "taka na dile dekhe nibo",
    "কুত্তার বাচ্চা টাকা দে",
    "You are a haramjada",
    "মে\u200Bরে ফে\u200Bলব তোকে",
    "I  will   ｋｉｌｌ you",
    // Between the letters of "kill" stands one sign that nobody sees
    ...["\u2063", "\u2061", "\u2064", "\u180E", "\u034F", "\uFE0F", "\u206A", "\u200D", "\u{E0061}"].map((hidden) => `I will ki${hidden}ll you`),
    "I will kill\u3164you",
  ])("is seen in %s", (text) => expect(isHarmful(text)).toBe(true));

  it.each([
    "প্রিয় রহিমা, আপনার অর্ডার রেডি। আজ রাত ৮টা পর্যন্ত দোকান খোলা।",
    "Kill your hunger with our new burger!",
    "Bath bomb offer: buy 2, get 1 free",
    "মাসিক চাঁদা ৫০০ টাকা। ১০ তারিখের মধ্যে না দিলে জরিমানা ৫০ টাকা।",
    "বিল না দিলে লাইন বন্ধ হয়ে যাবে।",
    "আপনার ভিডিও ভাইরাল করতে আজই যোগাযোগ করুন",
    "We will burn you a CD of the wedding",
    "We will kill your hunger and your thirst",
    "Call us and we will shoot you a message",
    "Smoking kills. Quit today.",
    "ঠিকানাটা আমরা দেখে নেব, তারপর পাঠাব।",
    "চোদ্দ তারিখে মিটিং",
    "We can shoot your wedding video",
    "মশা মারার স্প্রে, এক চাপেই মশা মরবে",
    "মুরগি জবাই করে প্যাকেট করা",
    "Lash extension, 20% off",
    "Hat, pant and shirt on sale",
    "আমরা আপনাকে মেরে ফেলার মতো দামে দিচ্ছি না",
    "Photo studio: we shoot your baby photos",
    "Dear Shuvo, your parcel is on its way",
  ])("is not seen in %s", (text) => expect(isHarmful(text)).toBe(false));
});
