import { lookup as resolve } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { env } from "../../../config/env.js";

/**
 * A webhook makes our own server open an address a stranger typed. Without this list that could be our database,
 * a machine next to ours or the cloud provider's settings page, all of which trust whoever asks from inside.
 */
const inside = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  inside.addSubnet(address, bits, "ipv4");

/** Of IPv6 only 2000::/3 is on the internet, and these parts of it hide other addresses inside */
const internet = new BlockList();
internet.addSubnet("2000::", 3, "ipv6");
for (const [address, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const)
  inside.addSubnet(address, bits, "ipv6");

export function isPublicAddress(ip: string) {
  const version = isIP(ip);
  if (version === 4) return !inside.check(ip, "ipv4");
  return version === 6 && internet.check(ip, "ipv6") && !inside.check(ip, "ipv6");
}

/** While developing, the customer's server runs on the same computer. Production never allows that. */
const LOCAL_IS_FINE = env.NODE_ENV !== "production";

const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, "");

/** What we can say about an address before opening it. A name may still lead inside, which guardedLookup finds out. */
export function mayOpen(address: string, localIsFine = LOCAL_IS_FINE) {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  if (url.username || url.password) return false;
  if (localIsFine && url.protocol === "http:") return true;
  return url.protocol === "https:" && (localIsFine || isIP(hostOf(url)) === 0 || isPublicAddress(hostOf(url)));
}

/** Looks the name up and refuses it when it leads inside. The connection uses this very answer, so the name cannot lead elsewhere a moment later. */
export const guardLookup =
  (localIsFine: boolean): LookupFunction =>
  (hostname, options, done) =>
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      const [first] = addresses ?? [];
      if (error || !first) return done(error ?? new Error("The name has no address"), "", 0);
      if (!localIsFine && !addresses.every(({ address }) => isPublicAddress(address))) return done(new Error("The name leads to a private address"), "", 0);
      if (options.all) return done(null, addresses);
      done(null, first.address, first.family);
    });

export const guardedLookup = guardLookup(LOCAL_IS_FINE);
