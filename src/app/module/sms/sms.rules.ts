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
  "lottery|lotto|jackpot|prizes?(?![ -](?:giving|distribution) (?:ceremony|day|program))|winners?|(?:you|u)(?:'ve| have)? won|puroskar|jitechen|jitesen|lotari",
  "লটারি|লটারী|(?:পুরস্কার|পুরষ্কার)(?! বিতরণ(?:ী| অনুষ্ঠান))|জিতেছেন|জিতছেন|বিজয়ী|জ্যাকপট",
);
/** Tells the reader that they won, which only a scam does next to a PIN or a blocked account. A school writes about winners too. */
const YOU_WON = wordsOf(
  "lottery|lotto|jackpot|lotari|(?:you|u)(?:'ve| have)? won|lucky winner|(?:you are|you're|apni) (?:the |a |our )?winner|prize money|jitechen|jitesen|puroskar peyechen",
  "লটারি|লটারী|জ্যাকপট|জিতেছেন|জিতছেন|(?:পুরস্কার|পুরষ্কার) পেয়েছেন|বিজয়ী (?:হয়েছেন|নির্বাচিত)",
);
/** Pintu, Pinaki and Pinu are names */
const PIN = "পিন(?![\\u09CD\\u09BE\\u09C1])";
const SECRET = wordsOf("pin|pins|otp|passwords?|passcode|cvv|pin ?code", `${PIN}|ওটিপি|পাসওয়ার্ড|পাসকোড|গোপন (?:কোড|নম্বর|নাম্বার)`);
/** "Your bKash account is blocked, verify now" */
const SCARE =
  /(?:account|acount|অ্যাকাউন্ট|একাউন্ট|এ্যাকাউন্ট).{0,60}(?:block|suspend|verify|locked|close|বন্ধ|ব্লক|ভেরিফাই|লক)|(?:block|suspend|verify|ব্লক|ভেরিফাই).{0,60}(?:account|অ্যাকাউন্ট|একাউন্ট)/iu;

/** Hide where they lead, so a person cannot judge them either */
const SHORTENERS = new Set(
  "bit.ly tinyurl.com t.co goo.gl is.gd v.gd ow.ly buff.ly cutt.ly rebrand.ly rb.gy shorturl.at t.ly tiny.cc s.id bl.ink short.io soo.gd clck.ru qr.ae adf.ly lnkd.in tiny.one urlz.fr n9.cl u.to da.gd x.gd surl.li shorturl.asia dub.sh bitly.com j.mp cutt.us v.ht wa.link lnk.to bit.do gg.gg ouo.io kutt.it t2m.io".split(
    " ",
  ),
);

/** Anyone can make a page or a form there, so one that was looked at says nothing about the next. Such a link is known only as a whole. */
const SHARED =
  "facebook.com fb.com fb.me m.me messenger.com instagram.com whatsapp.com wa.me t.me telegram.me youtube.com youtu.be tiktok.com x.com twitter.com linkedin.com pinterest.com google.com forms.gle g.page dropbox.com mediafire.com mega.nz wetransfer.com linktr.ee medium.com notion.so jotform.com typeform.com surveymonkey.com github.com office.com live.com 1drv.ms sharepoint.com tally.so airtable.com canva.com calendly.com zoom.us discord.gg discord.com telegra.ph bio.link lnk.bio beacons.ai taplink.cc solo.to carrd.co snapchat.com threads.net reddit.com quora.com vimeo.com imgur.com ibb.co scribd.com issuu.com daraz.com.bd bikroy.com".split(
    " ",
  );

/** Endings that are surely a website */
const SURE =
  "com|net|org|info|biz|xyz|shop|store|online|site|website|top|link|click|app|dev|win|vip|live|club|fun|pro|page|icu|buzz|life|today|tech|sbs|cfd|cam|cyou|support|help|email|zip|mov|agency|digital|services|center|finance|loan|loans|world|zone|space|host|blog|asia|mobi|tel|network|systems|solutions|cloud|codes|software|rocks|guru|expert|bet|casino|bid|trade|stream|racing|monster|quest|bond|lat|ooo|wiki|news|download|pub|ink|social|games|" +
  "ae|af|ag|ai|ao|aq|au|aw|ax|az|bb|bd|bf|bg|bh|bi|bj|bn|bo|br|bs|bw|bz|ca|cc|cd|cf|cg|ci|ck|cl|cn|co|cr|cu|cw|cx|cy|cz|dj|dk|dz|ec|ee|es|et|eu|fi|fj|fk|fm|fo|fr|ga|gd|gf|gg|gh|gi|gl|gn|gq|gr|gs|gt|gu|gw|gy|hk|hn|hr|ht|hu|ie|il|io|iq|ir|jm|jp|kn|kp|kr|kw|ky|kz|lb|lc|li|lk|lr|ls|lt|lu|lv|ly|mc|mh|mk|ml|mn|mp|mq|mt|mu|mv|mw|mx|mz|nc|nf|ng|nl|np|nr|nu|nz|om|pe|pf|pg|pk|pn|pt|pw|py|qa|ro|ru|rw|sb|sc|sd|sg|si|sn|ss|su|sv|sx|sy|sz|td|tf|tg|th|tj|tk|tl|tm|tn|tr|tt|tv|tw|tz|ua|ug|uk|us|uy|uz|va|vc|ve|vg|vi|vn|vu|wf|ws|ye|yt|za|zm|zw";
/**
 * Endings that are also words or names: "Come today.It is open", "call.me", "Md.Al Amin", "Dr.Md Karim", "off.Delivery is free". They only
 * count when the name in front of them is none a sentence has, as in "bkash-update.in", "offer24.me" and "winbd.co.in", or with
 * something behind them.
 */
const WORDS =
  "ac|ad|al|am|ar|as|at|ba|be|bt|by|ch|cm|cv|de|dm|do|eg|er|gb|ge|gm|gp|hm|id|im|in|is|it|je|jo|ke|kg|kh|ki|km|la|ma|md|me|mg|mm|mo|mr|ms|my|na|ne|ni|no|pa|ph|pl|pm|pr|ps|re|rs|sa|se|sh|sk|sl|sm|so|sr|st|tc|to|" +
  "academy|bank|business|care|cash|chat|clothing|company|credit|date|deals|delivery|design|education|exchange|express|fashion|free|game|gift|gifts|gold|group|health|inc|international|llc|ltd|market|marketing|media|money|now|one|photos|plus|review|reviews|sale|school|science|shopping|studio|team|travel|work|works";
/** Amounts, as in "500.tk", the degrees B.Com and M.Sc, and someone's initials in front of their business: "M.R.Shop" */
const NO_SITE =
  /^(?:[\d.]+\.(?:tk|cr|lk|ml|hr|th|lt|tn|kw|dz|pk|mn|mt)|[bm]\.(?:com|sc)(?:\.(?:hons?|honours|pass|nursing|eng|engg|engineering|agri|[a-z]{2}))?|(?:[a-z]\.){2,}(?:[a-z]{2}|shop|store|agency|center|digital|services|software|systems|solutions|network))$/;
const ENDS_IN_WORD = new RegExp(`(?<!\\.(?:${SURE}))\\.(?:${WORDS})$`);
/** A name with "-" or a number behind letters */
const ODD_NAME = /-|[a-z]\d/;
/** But not a thing from a shop, when the space behind the sentence is missing: "New T-shirt.In stock", "Vivo Y21.In stock" */
const THING =
  /^(?:t-shirts?|pre-orders?|eid-ul-[a-z]+|cash-on-delivery|[a-z0-9]+-piece|buy-\d-get-\d|non-ac|check-up|x-ray|iphone\d{1,2}|[a-z]\d{1,3})\.[a-z]+$/;
const GOES_ON = /^(?:\/|[?#]\S|:(?:80|443|\d{4,5})(?!\d))/;

/** Whether a name without "https" or "www" in front of it is a website. `rest` is what stands behind it. */
const isSite = (name: string, rest: string) =>
  GOES_ON.test(rest) || (!NO_SITE.test(name) && (!ENDS_IN_WORD.test(name) || (ODD_NAME.test(name) && !THING.test(name))));

const HOST = "(?:[a-z0-9-]+\\.)+";
/** "https://shop.com@bit.ly/x" and "https://bit.ly\x" both open bit.ly, and "https://evil.com,.shop.com" opens evil.com */
const WHOLE = "(?:https?://|www\\.)(?:[^\\s/?#\\\\]*@)?(?<full>\\[[^\\]\\s]+\\]|[\\p{L}\\p{M}\\p{N}.-]+)";
/** A longer name counts as a whole: "shop.com.evil.example" does not belong to shop.com */
const SURE_END = `(?:${SURE})(?:\\.[a-z0-9-]+)*(?![\\p{L}\\p{N}-])`;
const ADDRESS = "(?:\\d{1,3}\\.){3}\\d{1,3}(?=[/:]\\S)";
const LINKS = new RegExp(
  `${WHOLE}|(?<![\\p{L}\\p{N}@-])(?<![^\\s.]\\.)(?<bare>${ADDRESS}|${HOST}(?:${SURE_END}|(?:${WORDS})(?![\\p{L}\\p{N}-])|[a-z]{2,}(?=/)))`,
  "giu",
);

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
const pathIn = (rest: string) => (/^(?::\d+)?([/?#\\]\S*)/.exec(rest)?.[1] ?? "").replaceAll("\\", "/").replace(/[/.,!?)।]+$/u, "");

/** The websites in a text, without our own. One where anyone can make a page comes with the page: "facebook.com/goodshop". */
export function sitesIn(text: string) {
  const ours = new URL(env.WEB_URL).hostname;
  const found = waysToRead(text).flatMap((way) =>
    [...way.matchAll(LINKS)].flatMap(({ 0: link, index, groups }) => {
      const host = (groups?.full ?? groups?.bare ?? "").toLowerCase().replace(/^www\.|[.,!)।]+$/gu, "");
      const rest = way.slice(index + link.length);
      if (!opens(host) || host === ours || (groups?.bare && !isSite(host, rest))) return [];
      return isShared(host) ? host + pathIn(rest) : host;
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

/** Asks for it */
const ASK = wordsOf(
  "send|give|tell|reply|enter|share|submit|provide|type|bring|need(?:ed)?|what is|what['’]s|(?:confirm|verify) (?:\\S+ ){0,3}(?:pin|otp|password|passcode|cvv)|" +
    "din|den|dao|dite|pathan|pathao|bolun|bolen|bolben|janan|janaben|likhun|lagbe|dorkar|koto",
  "(?:দিন|দেন|দাও|চাই)(?![\\p{L}\\p{M}])|দিতে|দিবেন|দেবেন|পাঠান|পাঠাও|পাঠাবেন|পাঠাতে|পাঠিয়ে|বলুন|বলেন|বলবেন|জানান|জানাবেন|লিখুন|লিখবেন|লাগবে|দরকার|প্রয়োজন|কত",
);
/** "Never tell anyone your PIN, even if they say you won" is what a bank writes, and "if someone asks for your PIN, hang up". */
const WARNING = wordsOf(
  "(?:never|(?:do|does|will) not|(?:don|doesn|won)['’]t) (?:ever )?(?:share|give|tell|send|disclose|ask)s?|(?:diben|deben|bolben|janaben|share korben|chai|chay) na|" +
    "if (?:someone|anyone|anybody)|fraudsters?|scammers?",
  "দেবেন না|দিবেন না|বলবেন না|জানাবেন না|শেয়ার করবেন না|(?:চাই|চায়|চাইবে|চাইব|চাইবো) না|কেউ.{0,80}?চাইলে|প্রতারক",
);
/** "Portal password: abc123" hands it out. "PIN: 01712345678" and "PIN in 5 minutes" do not. */
const HANDED_OUT =
  /(?:pin|otp|password|passcode|code|পিন|ওটিপি|কোড|পাসও\p{L}\p{M}*র্ড)[\s:=-]{0,3}(?:(?:is|হলো|হল|হচ্ছে)[\s:=-]{1,3})?(?!\+?(?:\p{Nd}[ -]?){9})(?=\S{0,40}\p{Nd})\S{4}/iu;

/** What a text has to do with a prize, and with a PIN, a code or a password. Each sentence is read on its own. */
function prizeAndSecret(text: string) {
  const has = (ways: string[], words: RegExp) => ways.some((way) => words.test(way));
  const whole = readings(text);
  if (!has(whole, PRIZE)) return null;
  const secrets = plain(text)
    .split(/[।\n]|[.!?]\s/u)
    .map((sentence) => ({ sentence, ways: readings(sentence) }))
    .filter(({ ways }) => has(ways, SECRET))
    .map(({ sentence, ways }) => ({ asks: has(ways, ASK), warns: has(ways, WARNING), isGiven: HANDED_OUT.test(sentence) }))
    .filter(({ asks, isGiven }) => asks || !isGiven);
  const youWon = has(whole, YOU_WON);
  return { secrets, youWon, isScare: youWon && has(whole, SCARE) };
}

/**
 * A prize for a PIN or a code, or a prize and a blocked account. No honest shop writes that, so such a campaign does not even wait for a
 * Super Admin. One that warns people does, because a bank tells how the scam goes, and it takes a person to see the difference.
 */
export function isClearScam(text: string) {
  const found = prizeAndSecret(text);
  if (!found || found.secrets.some(({ warns }) => warns)) return false;
  return found.isScare || found.secrets.some(({ asks }) => asks || found.youWon);
}

/**
 * For SMS that a customer's software sends one by one. Nobody can read those first, so what no honest shop writes is refused: a link that
 * hides where it leads, or a prize together with a link or a secret. A warning is no excuse here, or every scam would begin with one.
 */
export function isScam(text: string) {
  const sites = sitesIn(text);
  const found = prizeAndSecret(text);
  return sites.some(isShort) || (found !== null && (sites.length > 0 || found.isScare || found.secrets.length > 0));
}
