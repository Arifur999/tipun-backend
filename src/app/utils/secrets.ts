import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";

/** A keyed hash. Six digits are quick to guess from a plain hash, so nobody can read a code back without our secret. */
export const keyedHash = (value: string) => createHmac("sha256", env.AUTH_SECRET).update(value).digest("base64url");

/** Compares without giving away, through timing, how much of it was right. */
export const sameText = (a: string, b: string) => {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
};

export const makeCode = () => randomInt(0, 1_000_000).toString().padStart(6, "0");

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Letters and digits nobody can guess, for keys that are copied by hand. Forty of them are about 238 bits. */
export const randomText = (length: number) => Array.from({ length }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/** For values nobody can guess, such as an API key. Unlike keyedHash it still matches after AUTH_SECRET was changed. */
export const plainHash = (value: string) => createHash("sha256").update(value).digest("base64url");
