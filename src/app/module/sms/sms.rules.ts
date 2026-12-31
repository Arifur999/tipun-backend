import { env } from "../../../config/env.js";
import { visible } from "../../utils/visible.js";

/** What makes a text look like a scam or spam. A campaign with one of these waits until a Super Admin has read it. */
export const TEXT_RULES = ["PRIZE", "SECRET", "LINK"] as const;
export type TextRule = (typeof TEXT_RULES)[number];

/** A word of its own, in any script. "opinion" has no "pin" in it, but "পিনটা" has. */
export const wordsOf = (latin: string, bangla: string) =>
  new RegExp(`(?<![a-z0-9])(?:${latin})(?![a-z])|(?<![\\p{L}\\p{M}])(?:${bangla.normalize("NFKC")})`, "iu");

const PRIZE = wordsOf(
  "lottery|lotto|jackpot|prizes?|winners?|you(?:'ve| have)? won|puroskar|jitechen|jitesen|lotari",
  "লটারি|লটারী|পুরস্কার|পুরষ্কার|জিতেছেন|জিতছেন|বিজয়ী|জ্যাকপট",
);
const SECRET = wordsOf("pin|pins|otp|passwords?|passcode|cvv|pin ?code", "পিন|ওটিপি|পাসওয়ার্ড|পাসকোড|গোপন (?:কোড|নম্বর|নাম্বার)");
/** "Your bKash account is blocked, verify now" */
const SCARE =
  /(?:account|acount|অ্যাকাউন্ট|একাউন্ট|এ্যাকাউন্ট).{0,60}(?:block|suspend|verify|locked|close|বন্ধ|ব্লক|ভেরিফাই|লক)|(?:block|suspend|verify|ব্লক|ভেরিফাই).{0,60}(?:account|অ্যাকাউন্ট|একাউন্ট)/iu;

/** Hide where they lead, so a person cannot judge them either */
const SHORTENERS = new Set(
  "bit.ly tinyurl.com t.co goo.gl is.gd v.gd ow.ly buff.ly cutt.ly rebrand.ly rb.gy shorturl.at t.ly tiny.cc s.id bl.ink short.io soo.gd clck.ru qr.ae adf.ly lnkd.in tiny.one urlz.fr n9.cl u.to da.gd x.gd surl.li shorturl.asia dub.sh".split(
    " ",
  ),
);

/** Endings that are surely a website. "in", "me" or "be" only count with something behind them, because "Call.me" is a missing space. */
const SURE =
  "com|net|org|info|biz|xyz|shop|store|online|site|website|top|link|click|app|dev|io|co|bd|ly|gl|gd|cc|tk|ml|ga|cf|gq|win|vip|live|club|fun|pro|page|icu|buzz|life|today|tech|sbs|cfd|cam|cyou|ru|cn";
const HOST = "(?:[a-z0-9-]+\\.)+";
/** "https://shop.com@bit.ly/x" and "https://bit.ly\x" both open bit.ly, and "https://evil.com,.shop.com" opens evil.com */
const WHOLE = "(?:https?://|www\\.)(?:[^\\s/?#\\\\]*@)?(?<full>\\[[^\\]\\s]+\\]|[\\p{L}\\p{M}\\p{N}.-]+)";
/** A longer name counts as a whole: "shop.com.evil.example" does not belong to shop.com */
const SURE_END = `(?:${SURE})(?:\\.[a-z0-9-]+)*(?![\\p{L}\\p{N}-])`;
const ADDRESS = "(?:\\d{1,3}\\.){3}\\d{1,3}(?=[/:]\\S)";
const LINKS = new RegExp(`${WHOLE}|(?<![\\p{L}\\p{N}@-])(?<![^\\s.]\\.)(?<bare>${ADDRESS}|${HOST}(?:${SURE_END}|[a-z]{2,}(?=/)))`, "giu");

/** The same letters written in odd ways, and invisible ones between them, are an old trick */
export const plain = (text: string) =>
  visible(text)
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "");

const isUnder = (host: string, site: string) => host === site || host.endsWith(`.${site}`);
/** "Hotel 71 (2009)" is a name, "0171-2345" is not, and neither is a number with a letter here and there */
const PHONE = /(?:\p{Nd}[^\p{L}\p{Nd}]*){7}|(?:\p{Nd}\P{Nd}*){9}/u;
/** A link or a phone number inside a name takes people somewhere else: "Helpline 01712345678" in front of a code is a trap. */
export const leadsAway = (name: string) => sitesIn(name).length > 0 || PHONE.test(plain(name));

const isShort = (host: string) => [...SHORTENERS].some((site) => isUnder(host, site));

/**
 * Phones do not agree on where a link ends: at a sign nobody sees, at a letter that is not English, or at "%2e", which others read
 * as a dot. Every reading counts, so nobody can pass one site off as another.
 */
const waysToRead = (text: string) =>
  [text, text.replace(/\p{Default_Ignorable_Code_Point}/gu, " ")]
    .map(plain)
    .flatMap((way) => [way, way.replace(/。|%2e/giu, "."), way.replace(/\P{ASCII}+/gu, " ")]);

/** "https://bit" opens nothing, but a whole number is an address */
const opens = (host: string) => /[.\]]|^\d+$/.test(host);

/** The websites in a text, without our own */
export function sitesIn(text: string) {
  const ours = new URL(env.WEB_URL).hostname;
  const found = waysToRead(text)
    .flatMap((way) => [...way.matchAll(LINKS)])
    .map(({ groups }) => (groups?.full ?? groups?.bare ?? "").toLowerCase().replace(/^www\.|[.,!)।]+$/gu, ""));
  return [...new Set(found)].filter((host) => opens(host) && host !== ours);
}

/** The ones a Super Admin may remember for a customer. Behind a short link can be something else tomorrow. */
export const rememberable = (text: string) => sitesIn(text).filter((host) => !isShort(host));

/** Which rules a text meets. `knownSites` are websites of this customer that someone has looked at before. */
export function rulesMetBy(text: string, knownSites: string[] = []): TextRule[] {
  const clean = plain(text);
  const isNew = (host: string) => isShort(host) || !knownSites.some((site) => isUnder(host, site));
  const met = { PRIZE: PRIZE.test(clean), SECRET: SECRET.test(clean) || SCARE.test(clean), LINK: sitesIn(text).some(isNew) };
  return TEXT_RULES.filter((rule) => met[rule]);
}

/**
 * For SMS that a customer's software sends one by one. Nobody can read those first, so only what no honest shop writes is refused:
 * a link that hides where it leads, or a prize together with a link or a secret.
 */
export function isScam(text: string) {
  const met = rulesMetBy(text);
  return sitesIn(text).some(isShort) || (met.includes("PRIZE") && met.length > 1);
}

/** "Never tell anyone your PIN, even if they say you won" is what a bank writes. "Send your PIN. Tell nobody." is not. */
const WARNING = wordsOf("(?:never|do not|don['’]t) (?:ever )?(?:share|give|tell|send)", "দেবেন না|দিবেন না|বলবেন না|জানাবেন না|শেয়ার করবেন না");

/** A prize for a PIN or a code. No honest shop writes that, so a campaign with it does not even wait for a Super Admin. */
export function isClearScam(text: string) {
  const met = rulesMetBy(text);
  const sentences = plain(text).split(/।|[.!?]\s/u);
  return met.includes("PRIZE") && met.includes("SECRET") && !sentences.some((sentence) => WARNING.test(sentence) && SECRET.test(sentence));
}
