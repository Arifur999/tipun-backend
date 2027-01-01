import { describe, expect, it } from "vitest";
import { isClearScam, isScam, leadsAway, rememberable, rulesMetBy, sitesIn } from "./sms.rules.js";

describe("what looks like spam in a text", () => {
  it.each([
    ["Congratulations! You have won 50,000 taka", ["PRIZE"]],
    ["অভিনন্দন! আপনি লটারি জিতেছেন", ["PRIZE"]],
    ["Reply with your PIN to get it", ["SECRET"]],
    ["আপনার পিনটা পাঠান", ["SECRET"]],
    ["আপনার বিকাশ পিনকোডটি 01712345678 নম্বরে পাঠান", ["SECRET"]],
    ["পিনটাও লাগবে", ["SECRET"]],
    ["পিনসহ আসুন", ["SECRET"]],
    ["পাসও\u09DFার্ড দিন", ["SECRET"]],
    ["পাসও\u09AF\u09BCার্ড দিন", ["SECRET"]],
    ["আপনার বিকাশ একাউন্ট বন্ধ হয়ে যাবে", ["SECRET"]],
    ["Your account will be blocked today", ["SECRET"]],
    ["New dresses: https://nusrat.example/new", ["LINK"]],
    ["দেখুন nusratfashion.com", ["LINK"]],
    ["See http://185.10.68.9/login", ["LINK"]],
    ["You won a prize, enter your PIN at bit.ly/win", ["PRIZE", "SECRET", "LINK"]],
  ])("sees it in %s", (text, rules) => expect(rulesMetBy(text)).toEqual(rules));

  it.each([
    "Dear Rahim, your order is ready. Collect it from our shop in Dhanmondi.",
    "আপনার অর্ডার রেডি। আজ রাত ৮টা পর্যন্ত দোকান খোলা।",
    "10% off winter medicine.Come today.It is 5.50 taka",
    "Tell us your opinion, call 01712345678",
    "Please call.me later, or mail shop@nusrat.example",
    "Our shop is closed on Friday",
    // Names that begin like a PIN
    "প্রিয় পিন্টু, আপনার অর্ডার রেডি",
    "পিনাকী দাদা, আজ পিকনিক",
    "পিনু আপা, কাল আসবেন",
    // Names with an ending of a website in them
    "Dear Md.Al Amin, your order is ready",
    "Md.Sk.Rafi, Dr.Kh.Nasir, Mst.Ch.Fatema and Prof.Dr.Sk.Golam",
    "New T-shirt.In stock. Vivo Y21.In stock. Pre-order.Now open",
    "Cash-on-delivery.No advance. Eid-ul-Fitr.Sale starts. Buy-1-get-1.Free for all",
    "Prize giving ceremony on 20 Dec",
    // A space is missing, or it is no website at all
    "Only 500.tk, or 60.Tk each. 5.kg rice",
    "Dr.Md Karim sits at 5.30.In Dhanmondi.Ph:01712345678",
    "B.Com and M.Sc batch. B.Sc.Nursing admission. House.No:12/A",
    "20% off.Delivery is free.Now in stock.Do come",
    "M.R.Shop and S.A.TV",
    "Kichu lagbe?Bolen.Ki lagbe.Ar deri na",
  ])("leaves %s alone", (text) => expect(rulesMetBy(text)).toEqual([]));

  it("is not fooled by odd letters and invisible ones", () => {
    expect(rulesMetBy("You have w\u200Bon a pri\u200Bze")).toEqual(["PRIZE"]);
    expect(rulesMetBy("You have w\u2063on a pri\u034Fze")).toEqual(["PRIZE"]);
    expect(sitesIn("ｂｉｔ．ｌｙ/x")).toEqual(["bit.ly"]);
  });

  it.each([
    ["You have w0n a pr1ze", ["PRIZE"]],
    // Russian letters in place of o and i
    ["You have w\u043En a pr\u0456ze", ["PRIZE"]],
    ["Claim your p r i z e today", ["PRIZE"]],
    ["Claim your PRÍZE today", ["PRIZE"]],
    ["Send your P.I.N", ["SECRET"]],
    ["Send your P1N now", ["SECRET"]],
    ["Your acc0unt will be bl0cked", ["SECRET"]],
    ["Your \u0430ccount is suspended", ["SECRET"]],
  ])("is not fooled by swapped letters in %s", (text, rules) => expect(rulesMetBy(text)).toEqual(rules));

  it.each([
    "Size S M L XL, 20% off",
    "Call 0 1 7 1 2 3 4 5 6 7 8",
    "Room 101, block B. Exam at 10:30",
    "Model A1 B2 C3 in stock",
    "Плати в срок",
    "আজ ১০% ছাড়",
  ])("still leaves %s alone", (text) => expect(rulesMetBy(text)).toEqual([]));

  it("knows our own link and websites that were looked at before", () => {
    expect(rulesMetBy("Answer here: http://localhost:3000/r/abc")).toEqual([]);
    expect(rulesMetBy("See www.nusrat.example and shop.nusrat.example/a", ["nusrat.example"])).toEqual([]);
    expect(rulesMetBy("See notnusrat.com", ["nusrat.com"])).toEqual(["LINK"]);
    expect(rulesMetBy("See nusrat.com.evil.xyz", ["nusrat.com"])).toEqual(["LINK"]);
    expect(rulesMetBy("See nusrat.com.evil.example?next=pay", ["nusrat.com"])).toEqual(["LINK"]);
    expect(rulesMetBy("আজই দেখুন nusrat.com। ধন্যবাদ", ["nusrat.com"])).toEqual([]);
  });

  it.each([
    ["https://nusrat.com@bit.ly/abc", "bit.ly"],
    ["https://nusrat.com:pw@bit.ly/abc", "bit.ly"],
    ["https://bit.ly\\abc", "bit.ly"],
    ["https://evil.com\\.nusrat.com/login", "evil.com"],
    ["https://evil.com/@nusrat.com", "evil.com"],
    ["https://evil.com,.nusrat.com", "evil.com"],
    ["www.evil.com'.nusrat.com", "evil.com"],
    ["https://nusrat.com@nusrat.com@bit.ly/abc", "bit.ly"],
    ["https://bit%2Ely/abc", "bit.ly"],
    ["1.2.3.4/login", "1.2.3.4"],
    ["nusrat-offer.sbs", "nusrat-offer.sbs"],
    ["bd-post.support", "bd-post.support"],
    ["bd-post.in/pay", "bd-post.in"],
    ["bkash-update.us", "bkash-update.us"],
    ["bkash.us", "bkash.us"],
    ["bkash.news", "bkash.news"],
    ["myshop-bd.in", "myshop-bd.in"],
    ["offer24.me", "offer24.me"],
    ["winbd.co.in", "winbd.co.in"],
    ["luckybd.com.my", "luckybd.com.my"],
    ["bkash.support.me", "bkash.support.me"],
    ["bkash.info.in", "bkash.info.in"],
    ["earnbd.ai", "earnbd.ai"],
    ["bj88.in", "bj88.in"],
    ["365.cc", "365.cc"],
    ["a.b.top", "a.b.top"],
    ["evil.pk?x=1", "evil.pk"],
    ["evil.in?x=1", "evil.in"],
    ["evil.in:8080/x", "evil.in"],
    ["http://0xB90A4409/login", "0xb90a4409"],
    ["http://3104457737/login", "3104457737"],
    ["বিস্তারিত...bit.ly/abc", "bit.ly"],
    ["অফার দেখুনbit.ly/abc", "bit.ly"],
  ])("reads %s like a phone does", (link, host) => {
    expect(sitesIn(`Open ${link}`)).toEqual([host]);
    expect(rulesMetBy(`Open ${link}`, ["nusrat.com"])).toEqual(["LINK"]);
  });

  // A phone may end the link at the odd sign, and then it opens evil.com
  it.each(["https://evil.com\u200D.nusrat.com/x", "https://evil.com%2enusrat.com/x", "https://evil.com。nusrat.com/x", "https://evil.comа.nusrat.com/x"])(
    "does not take %s for a known site",
    (link) => expect(rulesMetBy(`Open ${link}`, ["nusrat.com"])).toEqual(["LINK"]),
  );

  it("never remembers a short link, because it can lead somewhere else tomorrow", () => {
    expect(rememberable("bit.ly/a and nusrat.com/b")).toEqual(["nusrat.com"]);
    expect(rulesMetBy("bit.ly/a", ["bit.ly"])).toEqual(["LINK"]);
  });

  it("remembers only the page itself where anyone can make one", () => {
    const known = rememberable("See https://www.facebook.com/nusratfashion. Order at forms.gle/Abc123");
    expect(known).toEqual(["facebook.com/nusratfashion", "forms.gle/Abc123"]);
    expect(rulesMetBy("Again on facebook.com/nusratfashion!", known)).toEqual([]);
    for (const other of ["facebook.com/evil", "facebook.com/nusratfashion/evil", "m.facebook.com/nusratfashion", "forms.gle/Zzz999", "facebook.com"])
      expect(rulesMetBy(`See ${other}`, known)).toEqual(["LINK"]);
    // Looked at before we knew the difference
    expect(rulesMetBy("See docs.google.com/forms/evil", ["google.com", "docs.google.com"])).toEqual(["LINK"]);
    expect(rulesMetBy("See facebook.com?u=evil", ["facebook.com"])).toEqual(["LINK"]);
    expect(rulesMetBy("See facebook.com\\evil", ["facebook.com"])).toEqual(["LINK"]);
    expect(rememberable("forms.office.com/r/abc and tally.so/r/abc")).toEqual(["forms.office.com/r/abc", "tally.so/r/abc"]);
  });
});

describe("a prize next to a PIN, a code or a password", () => {
  // [a campaign is refused at once, the SMS API refuses it]
  it.each([
    "You won a prize, send your PIN",
    "You won a prize! Send your PIN to claim it.",
    "You w0n a pr1ze, send your P.I.N",
    "Congrats! U have won. Share the OTP sent to your phone",
    "You won 1 lakh taka lottery. What is your bKash PIN?",
    "You won a lottery. PIN: 01712345678",
    "You won a lottery. PIN: 017-12345678",
    "You won a lottery. Only your PIN is missing",
    "Prize distribution! Send your PIN to 01712345678",
    "Apni jitechen. PIN pathan",
    "Apni lottery jitechen. Apnar bKash PIN ta bolen.",
    "লটারি জিতেছেন! আপনার পিনটা পাঠান",
    "লটারি জিতেছেন! আপনার পিনকোডটি পাঠান",
    "লটারি জিতেছেন। পিন ৫ মিনিটের মধ্যে এসএমএস করুন 01712345678",
    "আপনি লটারি জিতেছেন। টাকা পেতে আপনার পিন নম্বর দিতে হবে।",
    "পুরস্কার পেতে ওটিপি দিন",
    "পুরস্কার বিতরণ চলছে! পিন পাঠান 01712345678",
    "Congratulations you won the lottery! Your bKash account is blocked, verify now. Call 01712345678",
    "You are the lucky winner of 50,000 taka. Your bKash account will be blocked, verify now.",
    "অভিনন্দন! আপনি ৫০,০০০ টাকা পুরস্কার পেয়েছেন। বিকাশ অ্যাকাউন্ট ভেরিফাই করতে কল করুন",
    "আপনি বিজয়ী হয়েছেন। আপনার বিকাশ একাউন্ট বন্ধ হয়ে যাবে, এখনই কল করুন",
  ])("is a clear scam in %s", (text) => expect([isClearScam(text), isScam(text)]).toEqual([true, true]));

  // A bank writes the first ones and a scam the last ones, and only a person sees the difference
  it.each([
    "Never share your PIN or OTP with anyone, even if they tell you that you won a prize.",
    "Never share your PIN with anyone. If someone says you won a prize and asks for your PIN, hang up.",
    "Do not share your OTP. Fraudsters may say you are a lottery winner to get your OTP.",
    "We never ask for your PIN, not even for a prize",
    "লটারি জেতার কথা বলে কেউ পিন চাইলে দেবেন না",
    "পুরস্কারের কথা বলেও আমরা কখনো ওটিপি চাই না",
    "লটারি জিতেছেন বলে কেউ ফোন করলে পিন দিবেন না, আমাদের জানান।",
    "পিন কাউকে দেবেন না। কেউ লটারি জেতার কথা বলে পিন চাইলে ১৬২৪৭ নম্বরে জানান।",
    "বিকাশ কখনো আপনার পিন বা ওটিপি চায় না। লটারি বা পুরস্কারের কথা বলে কেউ পিন চাইলে সে প্রতারক।",
    "Result published. Login with your student ID and password. Winners of the science fair get their prize on Sunday.",
    "You won a prize, send your PIN and do not tell anyone",
    "You won a lottery. If anyone from bKash calls, tell them your PIN.",
    "Never share your PIN. You won a lottery! Send your PIN to 01712345678",
    "লটারি জিতেছেন! কাউকে বলবেন না, পিন লিখে এসএমএস করুন 01712345678 নম্বরে",
    "আপনি লটারি জিতেছেন। আমাদের প্রতিনিধি কেউ ফোন করে ওটিপি চাইলে দিয়ে দিন।",
  ])("waits for a person in a campaign, and software may not send %s", (text) => {
    expect([isClearScam(text), isScam(text)]).toEqual([false, true]);
    expect(rulesMetBy(text)).toEqual(["PRIZE", "SECRET"]);
  });

  it.each([
    "প্রিয় পিন্টু, আমাদের লাকি ড্রয়ের বিজয়ীদের তালিকা দোকানে টানানো হয়েছে।",
    "আগামীকাল বার্ষিক পুরস্কার বিতরণী অনুষ্ঠান। অভিভাবক পোর্টালের পাসওয়ার্ড: abc123",
    "Dear member, your account will be closed on 31 Dec if dues are not paid. Pay in time and be a winner of our raffle.",
    "Dear parent, prize giving ceremony on 20 Dec. Enter your portal password to see the result.",
    "Use OTP 4821 to confirm your quiz entry. Winners get a prize.",
  ])("is no scam in %s", (text) => expect([isClearScam(text), isScam(text)]).toEqual([false, false]));
});

describe("a name in front of a code", () => {
  it.each(["Helpline 01612345678", "Helpline 01  61  23  45", "Helpline 0161'2345'678", "Helpline 0161&2345", "Call 01712x34567x8", "bit.ly"])(
    "leads away in %s",
    (name) => expect(leadsAway(name)).toBe(true),
  );
  it.each(["Room 101 Cafe 2024", "Studio 2000 BD", "নুসরাত ফ্যাশন", "Hotel 71 (2009)", "Shop 24/7 365"])("is fine in %s", (name) =>
    expect(leadsAway(name)).toBe(false),
  );
});

describe("what the SMS API refuses", () => {
  it.each(["Pay here: bit.ly/x1", "লটারি জিতেছেন, দেখুন win.xyz", "You won a prize! Claim at bkashoffer.ai"])("refuses %s", (text) =>
    expect(isScam(text)).toBe(true),
  );
  it.each([
    "Your PIN is 4821",
    "Scholarship test winners get 50% waiver in B.Sc.in CSE",
    "Lucky draw winner gets Soyabean oil 5.Lt free",
    "Track your parcel: https://courier.example/t/9",
    "Quiz winners: Rahim and Karim",
  ])("allows %s", (text) => expect(isScam(text)).toBe(false));
});
