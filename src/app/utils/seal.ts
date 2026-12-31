import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";

const VERSION = "1";
const keyFor = (use: string) => Buffer.from(hkdfSync("sha256", env.DATA_KEY, "", use, 32));
const key = keyFor("seal");
const findKey = keyFor("find");

const IV = 12;
const TAG = 16;

interface Locked {
  iv: Buffer;
  tag: Buffer;
  locked: Buffer;
}

function lock(data: Buffer, about: string): Locked {
  const iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(about));
  const locked = Buffer.concat([cipher.update(data), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), locked };
}

function unlock({ iv, tag, locked }: Locked, about: string) {
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG }).setAAD(Buffer.from(about)).setAuthTag(tag);
  return Buffer.concat([decipher.update(locked), decipher.final()]);
}

/**
 * Encrypts something we have to read again later. `about` says whose it is, for example "webhook:<id>":
 * opening it needs the same words, so a sealed value copied into another row does not open there.
 */
export function seal(text: string, about: string) {
  const { iv, tag, locked } = lock(Buffer.from(text, "utf8"), about);
  return [VERSION, ...[iv, tag, locked].map((part) => part.toString("base64url"))].join(".");
}

/** Throws when it was changed, belongs to something else, or was sealed with another DATA_KEY. */
export function unseal(sealed: string, about: string) {
  const [version, ...parts] = sealed.split(".");
  const [iv, tag, locked] = parts.map((part) => Buffer.from(part, "base64url"));
  if (version !== VERSION || !iv || !tag || !locked) throw new Error("This is not a sealed value");
  return unlock({ iv, tag, locked }, about).toString("utf8");
}

/** Always the same for the same text, so we can see that two are equal without opening them. It goes with DATA_KEY, like the sealed value next to it. */
export const markOf = (text: string, about: string) => createHmac("sha256", findKey).update(`${about}:${text}`).digest("base64url");

/** The same for a file, without making it bigger */
export function sealBytes(data: Buffer, about: string) {
  const { iv, tag, locked } = lock(data, about);
  return Buffer.concat([Buffer.from(VERSION), iv, tag, locked]);
}

export function unsealBytes(sealed: Buffer, about: string) {
  const [start, end] = [VERSION.length + IV, VERSION.length + IV + TAG];
  if (sealed.length < end || sealed.toString("utf8", 0, VERSION.length) !== VERSION) throw new Error("This is not a sealed file");
  return unlock({ iv: sealed.subarray(VERSION.length, start), tag: sealed.subarray(start, end), locked: sealed.subarray(end) }, about);
}
