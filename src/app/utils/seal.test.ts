import { describe, expect, it } from "vitest";
import { seal, unseal } from "./seal.js";

describe("seal", () => {
  it("opens again to the same text, and never looks the same twice", () => {
    const [one, two] = [seal("গোপন কথা", "webhook:1"), seal("গোপন কথা", "webhook:1")];
    expect(one).not.toBe(two);
    expect(one).not.toContain("গোপন");
    expect(unseal(one, "webhook:1")).toBe("গোপন কথা");
  });

  it("does not open in another place or after a change", () => {
    const sealed = seal("secret", "webhook:1");
    expect(() => unseal(sealed, "webhook:2")).toThrow();
    const [version, iv, tag, data = ""] = sealed.split(".");
    expect(() => unseal([version, iv, tag, `${data.startsWith("A") ? "B" : "A"}${data.slice(1)}`].join("."), "webhook:1")).toThrow();
    expect(() => unseal("secret", "webhook:1")).toThrow();
  });
});
