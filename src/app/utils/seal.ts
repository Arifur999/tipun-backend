import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";

const VERSION = "1";
const key = Buffer.from(hkdfSync("sha256", env.DATA_KEY, "", "seal", 32));

/**
 * Encrypts something we have to read again later. `about` says whose it is, for example "webhook:<id>":
 * opening it needs the same words, so a sealed value copied into another row does not open there.
 */
export function seal(text: string, about: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(about));
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [VERSION, ...[iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url"))].join(".");
}

/** Throws when it was changed, belongs to something else, or was sealed with another DATA_KEY. */
export function unseal(sealed: string, about: string) {
  const [version, ...parts] = sealed.split(".");
  const [iv, tag, data] = parts.map((part) => Buffer.from(part, "base64url"));
  if (version !== VERSION || !iv || !tag || !data) throw new Error("This is not a sealed value");
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 }).setAAD(Buffer.from(about)).setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
