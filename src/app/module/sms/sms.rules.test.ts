import { describe, expect, it } from "vitest";
import { isClearScam, isScam, leadsAway, rememberable, rulesMetBy, sitesIn } from "./sms.rules.js";

describe("what looks like spam in a text", () => {
  it.each([
    ["Congratulations! You have won 50,000 taka", ["PRIZE"]],
    ["অভিনন্দন! আপনি লটারি জিতেছেন", ["PRIZE"]],
    ["Reply with your PIN to get it", ["SECRET"]],
    ["আপনার পিনটা পাঠান", ["SECRET"]],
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
  ])("leaves %s alone", (text) => expect(rulesMetBy(text)).toEqual([]));

  it("is not fooled by odd letters and invisible ones", () => {
    expect(rulesMetBy("You have w\u200Bon a pri\u200Bze")).toEqual(["PRIZE"]);
    expect(rulesMetBy("You have w\u2063on a pri\u034Fze")).toEqual(["PRIZE"]);
    expect(sitesIn("ｂｉｔ．ｌｙ/x")).toEqual(["bit.ly"]);
  });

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
});

describe("what a campaign refuses without a look", () => {
  it("is a prize for a secret, but not a warning about one", () => {
    expect(isClearScam("You won a prize, send your PIN")).toBe(true);
    expect(isClearScam("Never share your PIN or OTP, even if they say you won a prize")).toBe(false);
    expect(isClearScam("You won a prize! Send your PIN to claim it. Do not tell anyone.")).toBe(true);
    expect(isClearScam("লটারি জেতার কথা বলে কেউ পিন চাইলে দেবেন না")).toBe(false);
  });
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
  it.each(["Pay here: bit.ly/x1", "You won a prize, send your PIN", "লটারি জিতেছেন, দেখুন win.xyz"])("refuses %s", (text) => expect(isScam(text)).toBe(true));
  it.each(["Your PIN is 4821", "Track your parcel: https://courier.example/t/9", "Quiz winners: Rahim and Karim"])("allows %s", (text) =>
    expect(isScam(text)).toBe(false),
  );
});
