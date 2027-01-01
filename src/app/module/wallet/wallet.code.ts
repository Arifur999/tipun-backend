import { randomInt } from "node:crypto";

/** No 0, O, 1, I or L: people read this code out on the phone and copy it onto a bank slip. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** A short name for a recharge or a payout */
export const makeShortCode = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
