import { describe, expect, it } from "vitest";
import { markOf, seal, sealBytes, unseal, unsealBytes } from "./seal.js";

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

  it("marks the same text the same way, and shows nothing of it", () => {
    expect(markOf("1234567890", "nid")).toBe(markOf("1234567890", "nid"));
    expect(markOf("1234567890", "nid")).not.toBe(markOf("1234567890", "phone"));
    expect(markOf("1234567890", "nid")).not.toContain("1234567890");
  });

  it("does the same for a file", () => {
    const file = Buffer.from([0xff, 0xd8, 0, 1, 2, 3]);
    const sealed = sealBytes(file, "kyc-file:1:SELFIE");
    expect(sealed.includes(file)).toBe(false);
    expect(unsealBytes(sealed, "kyc-file:1:SELFIE")).toEqual(file);
    expect(() => unsealBytes(sealed, "kyc-file:2:SELFIE")).toThrow();
    sealed[sealed.length - 1] = (sealed.at(-1) ?? 0) ^ 1;
    expect(() => unsealBytes(sealed, "kyc-file:1:SELFIE")).toThrow();
    expect(() => unsealBytes(file, "kyc-file:1:SELFIE")).toThrow();
  });
});
