import { describe, expect, it } from "vitest";
import { isScam, rememberable, rulesMetBy, sitesIn } from "./sms.rules.js";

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
  });

  it.each([
    ["https://nusrat.com@bit.ly/abc", "bit.ly"],
    ["https://nusrat.com:pw@bit.ly/abc", "bit.ly"],
    ["https://bit.ly\\abc", "bit.ly"],
    ["https://evil.com\\.nusrat.com/login", "evil.com"],
    ["https://evil.com/@nusrat.com", "evil.com"],
  ])("reads %s like a phone does", (link, host) => {
    expect(sitesIn(`Open ${link}`)).toEqual([host]);
    expect(rulesMetBy(`Open ${link}`, ["nusrat.com"])).toEqual(["LINK"]);
  });

  it("never remembers a short link, because it can lead somewhere else tomorrow", () => {
    expect(rememberable("bit.ly/a and nusrat.com/b")).toEqual(["nusrat.com"]);
    expect(rulesMetBy("bit.ly/a", ["bit.ly"])).toEqual(["LINK"]);
  });
});

describe("what the SMS API refuses", () => {
  it.each(["Pay here: bit.ly/x1", "You won a prize, send your PIN", "লটারি জিতেছেন, দেখুন win.xyz"])("refuses %s", (text) => expect(isScam(text)).toBe(true));
  it.each(["Your PIN is 4821", "Track your parcel: https://courier.example/t/9", "Quiz winners: Rahim and Karim"])("allows %s", (text) =>
    expect(isScam(text)).toBe(false),
  );
});
