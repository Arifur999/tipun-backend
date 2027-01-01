import { readings } from "./readings.js";

/** With a small L in place of the i it looks the same in most letters */
const OURS = /(?<![\p{L}\p{M}])(t[il]pun|টিপুন)(?![\p{L}\p{M}])/iu;

/** Nobody else may call themselves by our name. A code "from Tipun" would look like the one we send for a login. */
export const isOurName = (name: string) => readings(name).some((way) => OURS.test(way));
