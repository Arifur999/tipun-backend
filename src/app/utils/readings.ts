import { plain } from "./visible.js";

/** Russian and Greek letters a person takes for an English one. Written as codes, because here they would look the same. */
const TWINS = {
  a: "\u0430\u0410\u03B1\u0391\u0251",
  b: "\u0432\u0412\u03B2\u0392\u044C\u042C",
  c: "\u0441\u0421\u03F2\u03F9",
  d: "\u0501",
  e: "\u0435\u0415\u03B5\u0395",
  g: "\u0261",
  h: "\u043D\u041D\u04BB\u04BA\u0397",
  i: "\u0456\u0406\u03B9\u0399\u0131",
  j: "\u0458\u0408",
  k: "\u043A\u041A\u03BA\u039A",
  l: "\u04CF\u04C0",
  m: "\u043C\u041C\u039C",
  n: "\u043F\u03B7\u039D",
  o: "\u043E\u041E\u03BF\u039F\u03C3",
  p: "\u0440\u0420\u03C1\u03A1",
  q: "\u051B",
  r: "\u0433",
  s: "\u0455\u0405",
  t: "\u0442\u0422\u03C4\u03A4",
  u: "\u03C5",
  v: "\u03BD\u0475",
  w: "\u051D\u03C9\u0448",
  x: "\u0445\u0425\u03C7\u03A7",
  y: "\u0443\u0423\u03B3\u03A5\u04AF\u04AE",
  z: "\u0396",
};
const LATIN = new Map(Object.entries(TWINS).flatMap(([latin, odd]) => [...odd].map((letter) => [letter, latin] as const)));
const DIGITS: Record<string, string> = { "0": "o", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };

const ACCENTS = /[\u0300-\u036F]/g;
/** "P.I.N" or "p r i z e": three or more signs that stand alone, with the same small gap between them */
const SPREAD = /(?<![\p{L}\p{N}])[a-z0-9@$](?:[ ._*-][a-z0-9@$]){2,}(?![\p{L}\p{N}])/giu;
const WORD = /[\p{L}\p{M}\p{N}@$]+/gu;

/** "1" can stand for an i, as in "pr1ze", or for an l, as in "k1ll" */
const swapDigits = (text: string, one: "i" | "l") =>
  text
    .replace(WORD, (word) => (/[a-z]/i.test(word) ? word.replace(/[013457@$]/g, (sign) => (sign === "1" ? one : (DIGITS[sign] ?? sign))) : word))
    .replace(/(?<=[a-z])[!|](?=[a-z])/gi, one);

/**
 * Every way a person may read a text in which letters were swapped for ones that look alike, or pulled apart, to get around our rules.
 * The first one is the text as it is. A word that is searched for has to be looked for in all of them. Nobody can think of every trick,
 * so this only stops the easy ones.
 */
export function readings(text: string) {
  const clean = plain(text);
  const latin = clean
    .normalize("NFD")
    .replace(ACCENTS, "")
    .normalize("NFC")
    .replace(/[\u0370-\u052F\u0131\u0251\u0261]/g, (letter) => LATIN.get(letter) ?? letter)
    .replace(SPREAD, (word) => word.replace(/[ ._*-]/g, ""));
  return [...new Set([clean, latin, swapDigits(latin, "i"), swapDigits(latin, "l")])];
}
