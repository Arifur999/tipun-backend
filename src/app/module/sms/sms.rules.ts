import { env } from "../../../config/env.js";
import { readings } from "../../utils/readings.js";
import { plain } from "../../utils/visible.js";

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
  "bit.ly tinyurl.com t.co goo.gl is.gd v.gd ow.ly buff.ly cutt.ly rebrand.ly rb.gy shorturl.at t.ly tiny.cc s.id bl.ink short.io soo.gd clck.ru qr.ae adf.ly lnkd.in tiny.one urlz.fr n9.cl u.to da.gd x.gd surl.li shorturl.asia dub.sh bitly.com j.mp cutt.us v.ht".split(
    " ",
  ),
);

/** Anyone can make a page or a form there, so one that was looked at says nothing about the next. Such a link is known only as a whole. */
const SHARED =
  "facebook.com fb.com fb.me m.me messenger.com instagram.com whatsapp.com wa.me t.me telegram.me youtube.com youtu.be tiktok.com x.com twitter.com linkedin.com pinterest.com google.com forms.gle g.page dropbox.com mediafire.com mega.nz wetransfer.com linktr.ee medium.com notion.so jotform.com typeform.com surveymonkey.com github.com".split(
    " ",
  );

/** Endings that are surely a website. "in", "me" or "be" only count with something behind them, because "Call.me" is a missing space. */
const SURE =
  "com|net|org|info|biz|xyz|shop|store|online|site|website|top|link|click|app|dev|io|co|bd|ly|gl|gd|cc|tk|ml|ga|cf|gq|win|vip|live|club|fun|pro|page|icu|buzz|life|today|tech|sbs|cfd|cam|cyou|ru|cn|support|help|email|zip|mov|uk|eu|ai|tv|agency|digital|services|center|finance|loan|loans|world|zone|space|host|website|blog|asia|mobi|tel|ws|pw|su|network|systems|solutions|cloud|codes|software|rocks|guru|expert|bet|casino|bid|trade|stream|racing|monster|quest|bond|lat|ooo|wiki";
const HOST = "(?:[a-z0-9-]+\\.)+";
/** "https://shop.com@bit.ly/x" and "https://bit.ly\x" both open bit.ly, and "https://evil.com,.shop.com" opens evil.com */
const WHOLE = "(?:https?://|www\\.)(?:[^\\s/?#\\\\]*@)?(?<full>\\[[^\\]\\s]+\\]|[\\p{L}\\p{M}\\p{N}.-]+)";
/** A longer name counts as a whole: "shop.com.evil.example" does not belong to shop.com */
const SURE_END = `(?:${SURE})(?:\\.[a-z0-9-]+)*(?![\\p{L}\\p{N}-])`;
const ADDRESS = "(?:\\d{1,3}\\.){3}\\d{1,3}(?=[/:]\\S)";
const LINKS = new RegExp(`${WHOLE}|(?<![\\p{L}\\p{N}@-])(?<![^\\s.]\\.)(?<bare>${ADDRESS}|${HOST}(?:${SURE_END}|[a-z]{2,}(?=/)))`, "giu");

const isUnder = (host: string, site: string) => host === site || host.endsWith(`.${site}`);
/** "Hotel 71 (2009)" is a name, "0171-2345" is not, and neither is a number with a letter here and there */
const PHONE = /(?:\p{Nd}[^\p{L}\p{Nd}]*){7}|(?:\p{Nd}\P{Nd}*){9}/u;
/** A link or a phone number inside a name takes people somewhere else: "Helpline 01712345678" in front of a code is a trap. */
export const leadsAway = (name: string) => sitesIn(name).length > 0 || PHONE.test(plain(name));

/** A site with something behind it, as sitesIn() gives for shared ones */
const isPage = (site: string) => /[/?#]/.test(site);
const isShort = (site: string) => !isPage(site) && [...SHORTENERS].some((short) => isUnder(site, short));

/**
 * Phones do not agree on where a link ends: at a sign nobody sees, at a letter that is not English, or at "%2e", which others read
 * as a dot. Every reading counts, so nobody can pass one site off as another.
 */
const waysToRead = (text: string) =>
  [text, text.replace(/\p{Default_Ignorable_Code_Point}/gu, " ")]
    .map(plain)
    .flatMap((way) => [way, way.replace(/。|%2e/giu, "."), way.replace(/\P{ASCII}+/gu, " ")]);

/** "https://bit" opens nothing, but a whole number is an address, also in the way programmers write it */
const opens = (host: string) => /[.\]]|^(?:\d+|0x[0-9a-f]+)$/.test(host);

const isShared = (host: string) => SHARED.some((site) => isUnder(host, site));
/** What comes after the host: "/goodshop", without the full stop of the sentence */
const pathIn = (rest: string) => (/^(?::\d+)?([/?#]\S*)/.exec(rest)?.[1] ?? "").replace(/[/.,!?)।]+$/u, "");

/** The websites in a text, without our own. One where anyone can make a page comes with the page: "facebook.com/goodshop". */
export function sitesIn(text: string) {
  const ours = new URL(env.WEB_URL).hostname;
  const found = waysToRead(text).flatMap((way) =>
    [...way.matchAll(LINKS)].flatMap(({ 0: link, index, groups }) => {
      const host = (groups?.full ?? groups?.bare ?? "").toLowerCase().replace(/^www\.|[.,!)।]+$/gu, "");
      if (!opens(host) || host === ours) return [];
      return isShared(host) ? host + pathIn(way.slice(index + link.length)) : host;
    }),
  );
  return [...new Set(found)];
}

/** "shop.nusrat.com" belongs to nusrat.com. A page on a shared site belongs to nobody but itself. */
const isKnown = (site: string, known: string) => (isPage(site) ? site === known : isUnder(site, known));

/** The ones a Super Admin may remember for a customer. Behind a short link can be something else tomorrow. */
export const rememberable = (text: string) => sitesIn(text).filter((host) => !isShort(host));

/** Which rules a text meets. `knownSites` are websites of this customer that someone has looked at before. */
export function rulesMetBy(text: string, knownSites: string[] = []): TextRule[] {
  const ways = readings(text);
  const has = (words: RegExp) => ways.some((way) => words.test(way));
  const isNew = (site: string) => isShort(site) || !knownSites.some((known) => isKnown(site, known));
  const met = { PRIZE: has(PRIZE), SECRET: has(SECRET) || has(SCARE), LINK: sitesIn(text).some(isNew) };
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
