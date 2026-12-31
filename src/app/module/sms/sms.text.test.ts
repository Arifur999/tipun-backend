import { describe, expect, it } from "vitest";
import { countParts, fillIn } from "./sms.text.js";

describe("countParts", () => {
  it.each([
    ["a".repeat(160), 1],
    ["a".repeat(161), 2],
    ["a".repeat(306), 2],
    ["a".repeat(307), 3],
    ["ক".repeat(70), 1],
    ["ক".repeat(71), 2],
    ["ক".repeat(134), 2],
    ["ক".repeat(135), 3],
    // One Bangla letter or curly quote makes the whole text count as Bangla
    [`${"a".repeat(70)}’`, 2],
    // € takes the room of two
    [`${"a".repeat(159)}€`, 2],
    ["é".repeat(160), 1],
    ["😀".repeat(35), 1],
    ["😀".repeat(36), 2],
  ])("%s", (text, parts) => expect(countParts(text)).toBe(parts));
});

describe("fillIn", () => {
  const link = "https://tipun.test/r/abc";
  it("puts in the name and the link", () => {
    expect(fillIn("প্রিয় {name}, দেখুন: {link}", { name: "রহিমা", link })).toBe(`প্রিয় রহিমা, দেখুন: ${link}`);
  });
  it("still reads well without a name", () => {
    expect(fillIn("প্রিয় {name}, অফার চলছে", { name: null, link })).toBe("প্রিয়, অফার চলছে");
    expect(fillIn("{name}, your order is ready", { name: null, link })).toBe("your order is ready");
    expect(fillIn("Hi {name} {name}! Bye\n{name}", { name: null, link })).toBe("Hi! Bye");
  });
  it("stays quick with a text full of spaces, also for ten thousand people", () => {
    const text = `a${" ".repeat(598)}b`;
    const start = performance.now();
    for (let person = 0; person < 10_000; person++) fillIn(text, { name: null, link });
    // It took four seconds once
    expect(performance.now() - start).toBeLessThan(500);
  });
  it("never reads a name as a command", () => {
    expect(fillIn("Hi {name}", { name: "{link} $& $1", link })).toBe("Hi {link} $& $1");
  });
  it("knows the Bangla words too", () => {
    expect(fillIn("প্রিয় {নাম}: {লিংক}", { name: "Karim", link })).toBe(`প্রিয় Karim: ${link}`);
    expect(fillIn("{নাম}, অফার", { name: null, link })).toBe("অফার");
  });
});
