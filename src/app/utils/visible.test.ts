import { expect, it } from "vitest";
import { visible } from "./visible.js";

it("takes out what nobody sees", () => {
  expect(visible("ki\u2063ll\u00AD y\u200Bou\u{E0061}\uFEFF")).toBe("kill you");
  expect(visible("a\u3164b\u2800c")).toBe("a b c");
});

it("leaves Bangla letters and emojis as they are", () => {
  for (const text of ["র\u200D্যাব", "আল্\u200Cলাহ", "❤\uFE0F", "👨\u200D👩\u200D👧", "one\ntwo"]) expect(visible(text)).toBe(text);
});
