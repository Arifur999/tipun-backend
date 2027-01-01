import { expect, it } from "vitest";
import { isOurName } from "./ourName.js";

it.each([
  "Tipun",
  "TIPUN support",
  "the tipun-team",
  "টিপুন",
  "টিপুন হেল্প",
  "Tlpun",
  "T1pun",
  "\u03A4ipun",
  "T\u0456pun",
  "Ｔｉｐｕｎ",
  "T i p u n",
  "T.I.P.U.N",
  "T\u200Bipun",
  "Típun",
])("knows our name in %s", (name) => expect(isOurName(name)).toBe(true));
it.each(["Arti Punjabi", "Artipun", "Nusrat Fashion", "Studio 2000 BD", "Room 101 Cafe", "নুসরাত ফ্যাশন"])("leaves %s alone", (name) =>
  expect(isOurName(name)).toBe(false),
);
