import { describe, expect, it } from "vitest";
import { guardLookup, isPublicAddress, mayOpen } from "./webhook.address.js";

describe("isPublicAddress", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.20.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255"])(
    "keeps us out of %s",
    (ip) => {
      expect(isPublicAddress(ip)).toBe(false);
    },
  );

  it.each([
    "::1",
    "::",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "64:ff9b::7f00:1",
    "2002:7f00:1::",
    "2001::1",
    "ff02::1",
    "shop.example.com",
    "",
  ])("keeps us out of %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each(["8.8.8.8", "103.4.145.10", "172.32.0.1", "2606:4700:4700::1111"])("lets %s through", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });
});

describe("mayOpen in production", () => {
  const open = (url: string) => mayOpen(url, false);

  it("wants https and a public address, however it is written", () => {
    expect(open("https://shop.example.com/hooks/tipun")).toBe(true);
    expect(open("https://8.8.8.8:8443/hook")).toBe(true);
    for (const url of [
      "http://shop.example.com",
      "ftp://shop.example.com",
      "file:///etc/passwd",
      "https://user:pass@shop.example.com",
      "https://127.0.0.1",
      "https://2130706433",
      "https://0x7f.1",
      "https://0177.0.0.1",
      "https://[::1]",
      "https://[::ffff:169.254.169.254]",
      "not an address",
    ])
      expect(open(url), url).toBe(false);
  });
});

describe("guardLookup", () => {
  const find = (localIsFine: boolean, all: boolean) =>
    new Promise((resolve) => guardLookup(localIsFine)("localhost", { all }, (error, address) => resolve(error ? error.message : address)));

  it("refuses a name that leads inside", async () => {
    expect(await find(false, true)).toBe("The name leads to a private address");
    expect(await find(false, false)).toBe("The name leads to a private address");
  });

  it("allows it while developing", async () => {
    expect(await find(true, false)).toMatch(/^(127\.0\.0\.1|::1)$/);
    expect(await find(true, true)).toEqual(expect.arrayContaining([expect.objectContaining({ address: expect.any(String) })]));
  });
});
