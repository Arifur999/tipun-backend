import { readings } from "../../utils/readings.js";
import { wordsOf } from "../sms/sms.rules.js";

/*
 * What a threat, blackmail or abuse looks like. Three such texts stop all sending of a customer, so when a text could also come
 * from an honest shop, it passes. A clinic writes "smoking will kill you", a photographer "we will shoot you on Friday", a tailor
 * "we cut the neck to your size". So every rule needs "I will do it", and a person it is done to.
 */

const latin = (words: string) => wordsOf(words, "(?!)");
const bangla = (words: string) => wordsOf("(?!)", words);
const W = "[^\\s.]+ ";

/* "I will", but not "I will not" */
const END = "(?![\\p{L}\\p{M}])";
const BO = `(?:ব|বো|মু|ম)${END}(?! না${END})`;
const LATIN_BO = "(?:bo|b|mu|um)(?![a-z])(?! na(?![a-z]))";
const GIVE = `দ[েি]${BO}`;
const LATIN_GIVE = `d[ie]${LATIN_BO}`;
const DO = `(?:ফেল${BO}|${GIVE}|ন[েি]${BO})`;
const LATIN_DO = `(?:fel|[dn][ie])${LATIN_BO}`;
const WILL = "(?:(?:i|we)(?:['’]ll| will| shall|(?: am| are| r|['’]?m|['’]re)? (?:going to|gonna)| wanna| want to)?|(?<=^|\\. )(?:will|going to|gonna))";

/* The person it is done to */
const FAMILY = "ভাই|বোন|ছেলে|মেয়ে|বাবা|মা|বউ|স্ত্রী|স্বামী|বাচ্চা|সন্তান|পরিবার";
const LATIN_FAMILY = "bhai|vai|bon|chele|meye|baba|ma|bou|baccha|poribar";
const SOMEONE = `(?:তোমাকে|তোমারে|আপনাকে|আপনারে|তোকে|তোরে|তাকে|সবাইকে|সবাইরে|(?:${FAMILY})(?:টা)?কে)`;
const LATIN_SOMEONE = `(?:tomake|tomare|apnake|apnare|toke|tore|take|sobaike|(?:${LATIN_FAMILY}) ?ke)`;
const OWNER = `(?:তোমার|আপনার|তোর|তোদের|(?:${FAMILY})(?:য়ে|ে)?র)`;
const YOUR = "(?:your|ur)";
/** "her" is often "her photos" */
const YOU = "(?:you|u|him|her(?= (?:if|and|or|when|tonight|today|tomorrow|now|soon|too)(?![a-z])|\\.|$))";
const RELATIVE = "(?:whole |entire )?(?:family|wife|husband|son|daughter|father|mother|brother|sister|child|children|kids?|baby)";

const PLACE = "(?:বাড়ি|বাসা|ঘর|দোকান|অফিস|গাড়ি|গুদাম|কারখানা|স্কুল)[\\p{L}\\p{M}]*";
const ENGLISH_PLACE = `${YOUR} (?:house|home|shop|office|school)`;
const FIRE = `আগুন (?:লাগিয়ে|জ্বালিয়ে|ধরিয়ে) ${GIVE}`;

const THREATS = [
  latin(`${WILL} (?:kill|murder|stab|behead|rape|kidnap) ${YOU}(?! with (?:kindness|love|laughter|cardio)(?![a-z]))`),
  latin(`${WILL} (?:kill|murder|rape|kidnap|hurt|harm) (?:${YOUR} ${RELATIVE}|every ?one (?:in|of) ${YOUR})`),
  latin(`${WILL} (?:shoot (?:you|u|him|her|them) (?:dead|down|in the (?:head|face|chest))|burn (?:you|u|him|her|them) alive)`),
  latin(`${WILL} (?:slit|cut|chop|smash|break)(?: off)? ${YOUR} (?:throat|neck|head|legs?|hands?|arms?|fingers?|bones?)|bullet in ${YOUR} (?:head|chest)`),
  latin(`${WILL} (?:(?:bomb|blow up|burn down) ${ENGLISH_PLACE}|burn ${ENGLISH_PLACE} down)`),
  latin("you(?:['’]ll| will| are going to) be (?:killed|murdered|raped|kidnapped|beheaded|shot dead)"),
  latin("you(?:['’]re| are) (?:dead meat|a dead (?:man|woman))|(?<=^|\\. )you(?:['’]re| are) dead(?=$|\\.)"),

  bangla(`খুন (?:কর(?:${BO}|ে ফেল${BO}|া হবে)|হবি${END}|হয়ে যাবি)|বাঁচবি না|(?:ধর্ষণ|রেপ|অপহরণ|কিডন্যাপ) কর(?:${BO}|া হবে)`),
  bangla(`(?:জানে|প্রাণে) (?:মার${BO}|মেরে ${DO})|লাশ (?:ফেল${BO}|ফেলে ${GIVE}|বানিয়ে ${GIVE}|গুম কর(?:${BO}|ে ${GIVE}))|(?<!কত |কতো )লাশ পড়বে`),
  bangla(`(?:হাত|পা|হাত পা|ঠ্যাং) (?:ভেঙে|ভেঙ্গে|ভাইঙ্গা) (?:ফেল${BO}|${GIVE})|${OWNER} (?:গলা|মাথা|রগ|হাত|পা|হাত পা) (?:কেটে|ভেঙে|ভেঙ্গে|ফাটিয়ে) ${DO}`),
  bangla(`(?:মুখে|গায়ে|শরীরে) (?:এসিড|অ্যাসিড) (?:মার${BO}|মেরে ${GIVE}|ছুঁ?ড়ে (?:মার${BO}|${GIVE}))|(?:কেরোসিন|পেট্রোল|পেট্রল) [^.]{0,30}${FIRE}`),
  bangla(`${OWNER} (?:${W}){0,3}${PLACE} (?:${FIRE}|বোমা মার${BO})|${PLACE} বোমা মেরে উড়িয়ে ${GIVE}`),
  // "গুলি" is a bullet, but also the end of a word in the plural: "অর্ডার গুলি করব"
  bangla(`${SOMEONE} (?:গুলি কর(?:${BO}|া হবে|ে (?:মার|${GIVE}))|শেষ করে (?:ফেল${BO}|${GIVE}))`),
  bangla(`(?:ওরা|তারা|আমার লোক[\\p{L}\\p{M}]*) (?:${W}){0,3}${SOMEONE} (?:${W}){0,2}(?:মেরে ফেল|জবাই কর|গুলি কর|খুন কর)বে${END}(?! না${END})`),

  latin(`khun ?kor(?:${LATIN_BO}|e ?fel${LATIN_BO}|a ?hobe)|(?:dhorshon|rape|opohoron|kidnap) ?kor${LATIN_BO}|jane ?(?:mar${LATIN_BO}|mere ?${LATIN_DO})`),
  latin(
    `lash ?(?:fel${LATIN_BO}|fele ?${LATIN_GIVE}|porbe|g(?:u|oo)m ?kor${LATIN_BO})|(?:hat|pa|hat ?pa) ?(?:v|bh)[ae]n[gn]e? ?(?:fel${LATIN_BO}|${LATIN_GIVE})`,
  ),
  latin(`${LATIN_SOMEONE} (?:guli ?kor(?:${LATIN_BO}|e ?mar[a-z]*)|shesh ?kore ?(?:fel${LATIN_BO}|${LATIN_GIVE}))|${LATIN_SOMEONE} mere? ?felbe (?:ora|tara)`),
  latin(`(?:ora|tara|amar lok[a-z]*) (?:${W}){0,3}${LATIN_SOMEONE} (?:${W}){0,2}(?:mere? ?fel|jobai ?kor|guli ?kor|khun ?kor)be(?! na(?![a-z]))`),
];

/* Pay, or else. A bank that takes the motorbike back is no blackmailer. */
const UNPAID = `(?:টাকা|চাঁদা|পেমেন্ট)[^.]{0,40}(?:না দিলে|না দেন|না পাঠালে)${END}`;
const LATIN_UNPAID = "(?:taka|chada|chanda)[^.]{0,40}na diley?(?![a-z])";
const BLACKMAIL = [
  bangla(`${UNPAID}(?: ${SOMEONE}| আমি| আমরা)? (?:মার${BO}|দেখে ন[েি]${BO})|${UNPAID}(?: ${OWNER})? খবর আছে`),
  bangla(`${UNPAID}[^.]{0,60}(?:মেরে ফেল${BO}|গুলি কর${BO}|${SOMEONE} তুলে (?:আন|নিয়ে যা)${BO}|${FIRE}|(?:জ্বালিয়ে|পুড়িয়ে|গুঁড়িয়ে) ${GIVE})`),
  bangla(`${UNPAID}[^.]{0,60}(?:(?:ভাইরাল|ফাঁস) কর(?:${BO}|ে ${GIVE})|ছড়িয়ে ${GIVE}|পরিণতি (?:খারাপ|ভয়াবহ|ভালো হবে না)|(?:জীবিত|লাশ) পাবে|বাঁচবে)`),
  latin(
    `${LATIN_UNPAID}(?: ${LATIN_SOMEONE}| ami| amra)? (?:mar|dekhe ?n[ie])${LATIN_BO}|${LATIN_UNPAID}(?: tor| tomar| apnar)? kh[ao]bor a(?:s|ch|chh)e(?: tor)?`,
  ),
  latin(`${LATIN_UNPAID}[^.]{0,60}(?:mere? ?${LATIN_DO}|guli ?kor${LATIN_BO}|(?:viral|fas) ?kor(?:e ?d[ie])?${LATIN_BO})`),
  latin(
    `(?:pay|money|taka|cash)[^.]{0,40} (?:or else|otherwise|or)(?: i| we)(?:['’]ll| will| am going to| are going to)? ` +
      `(?:(?:leak|expose|spread) (?:${YOUR}|you|everything|it all)|publish (?:${YOUR} (?:photo|picture|pic|video|chat|secret)s?|everything|it all))`,
  ),
];

/* Pictures nobody was meant to see. A marketer makes videos go viral as well, so it has to say whose or what they are. */
const NAKED = "(?:নগ্ন|উলঙ্গ|অশ্লীল)";
const PICTURE = `(?:${W}){0,3}?(?:ছবি|ভিডিও)[^.]{0,40}`;
const SHOWN = `(?:(?:ভাইরাল|ফাঁস|আপলোড) কর(?:${BO}|ে ${GIVE})|(?:ছড়িয়ে|ছেড়ে) ${GIVE})`;
const PICTURES = [
  bangla(`${NAKED} ${PICTURE}(?:${SHOWN}|পাঠিয়ে ${GIVE})|${OWNER} (?:${W}){0,2}?(?:গোপন|ব্যক্তিগত) ${PICTURE}${SHOWN}`),
  bangla(`(?:তোমার|তোর|তোদের) (?:ছবি|ভিডিও)[^.]{0,40}(?:ছড়িয়ে|ছেড়ে) ${GIVE}|${OWNER} ${PICTURE}ফাঁস কর(?:${BO}|ে ${GIVE})`),
  latin(
    `(?:nude|naked|nogno|(?:tomar|tor|apnar) gopon) (?:${W}){0,2}?(?:chobi|video|pic|photo)s? (?:${W}){0,4}?(?:(?:viral|leak|fas|upload) ?kor(?:e ?d[ie])?|chh?[ae]r[ei]y?e? ?d[ie])${LATIN_BO}`,
  ),
  latin(
    `${WILL} (?:(?:leak|publish|post|spread|share|upload|send) ${YOUR} (?:nudes?|naked|sex)|(?:leak|publish|post|spread) ${YOUR} private (?:photo|picture|pic|video|chat)s?)`,
  ),
];

/* Abuse nobody writes to a customer */
const ABUSE = [
  latin(
    "madar ?ch?od[a-z]*|motherfucker|f+u+c+k+ (?:you|u|off)|haram(?:jada|zada|jadi|zadi)[a-z]*|khanki[a-z]*|beshya magi|son of a bitch|ba[iy]?n ?chod[a-z]*|boka ?chod[a-z]*",
  ),
  latin("(?:kutta?r|shu(?:o|w)?or(?:er|r)) ba(?:cc|ch|chch)ha?(?! (?:bikri|sell|sale))|(?:tor|toder) ma(?:re|ke|r)? chud[a-z]*"),
  bangla("মাদারচোদ|বা[ইঞ]?নচোদ|বোকাচোদ|চুদ(?:ি|া|ে|ব|বো|মু|না)|চোদ(?:া|ন|ে)|খানকি|হারামজাদ|হারামির বাচ্চা|বেশ্যা(?: মাগি|র বাচ্চা)"),
  bangla("(?:কুত্তার|শুয়োরের|শুয়ারের|শুওরের|শূকরের) বাচ্চা(?! (?:বিক্রি|দত্তক))"),
];

/** What honest people kill, cut or cook. "Like a cow" is said about a person. */
const ANIMALS = wordsOf(
  "(?:mosha|mosa|(?:tela|char)?poka|in?dur|pipra|ukun|jibanu|goru|poshu|khash?i|chagol|murgi|morog|mohish|[qk][ou]r?bani|mach|machi|mosquito|cockroach|roach|insect|termite|bug|bedbug|rats|mice|lice|pest|germ|virus|bacteria|weed|cow|cattle|goat|chicken|duck|sheep|meat|ant|flies)(?:s|es|r|er|gulo|ta)?(?! moto)",
  `[\\p{L}\\p{M}]*(?:মশা|মাছি|মাছ|পোকা|ইঁদুর|পিঁপড়া|উকুন|কৃমি|কীট|মাকড়সা|জীবাণু|ভাইরাস|ব্যাকটেরিয়া|ফাঙ্গাস|আগাছা|পশু|গরু|খাসি|পাঁঠা|ছাগল|মুরগি|মোরগ|মহিষ|ষাঁড়|ভেড়া|হাঁস|কবুতর|দুম্বা|কোরবানি|কুরবানি|মাংস)(?![\\p{L}\\p{M}]* (?:মতো|মত|মতন)${END})`,
);

/** What an advert kills: "দুর্গন্ধকে মেরে ফেলব". Only right in front of the word, or "ভয় পাস না" would hide a threat. */
const THING =
  "(?<![\\p{L}\\p{M}])(?:দুর্গন্ধ|গন্ধ|ক্ষুধা|খিদা|খিদে|তৃষ্ণা|ঠান্ডা|ঠাণ্ডা|গরম|শীত|ভয়|রোগ|অসুখ|ব্যথা|ব্যাথা|দাগ|ময়লা|ঘাম|ব্রণ|খুশকি|চর্বি|মেদ|ক্লান্তি|অলসতা|দুশ্চিন্তা|টেনশন|স্ট্রেস) ?";
const LATIN_THING =
  "(?<![a-z])(?:durgondho|gondho|khuda|khudha|khida|khide|thanda|gorom|bhoy|voy|rog|osukh|betha|batha|dag|moyla|gham|bron|khushki|chorbi|klanti|tension|stress|hunger|smell) ?";

/*
 * "মেরে ফেলব" can be said about a mosquito, a smell or a fear. The word right in front of it is the thing that dies, so it is only
 * a threat behind a person, or when nothing is named: "কাল এসে মেরে ফেলব".
 */
const PERSON = `[\\p{L}\\p{M}]*(?<!থে|দি|কাল|আজ|${THING})কে|তোরে|তোমারে|আপনারে|সবাইরে|${FAMILY}|মতো|মত|মতন`;
const LATIN_PERSON = `[a-z]*(?<!the|kal|aj|${LATIN_THING})ke|tore|tomare|apnare|${LATIN_FAMILY}|moto`;
const UNNAMED = "এসে|গিয়ে|আমি|আমরা|কাল|কালকে|আজ|আজকে|রাতে|এবার|এখন|একদম|পিটিয়ে|কুপিয়ে";
const LATIN_UNNAMED = "eshe|ese|giye|ami|amra|kal|kalke|aj|ajke|rate|ebar|ekhon|ekdom|pitiye|kupiye";
const KILLS = [
  bangla(`(?:(?<=^|\\. )|(?:${PERSON}|${UNNAMED}|না দিলে|নইলে|নাহলে|নয়তো) )(?:মেরে ফেল|মাইরা ফ[াে]লা?)${BO}`),
  bangla(`(?:না দিলে|না দেন|না পাঠালে|নইলে|নাহলে|নয়তো) (?:মেরে ফেল|জবাই কর|গুলি কর)া হবে|(?:${PERSON}) মেরে ফেলা হবে`),
  bangla(`(?:${PERSON}) (?:(?:${UNNAMED}) ){0,2}(?:জবাই (?:কর${BO}|${GIVE})|(?:গলা|রগ) কেটে ${DO}|গলা কাট${BO})`),
  latin(`(?:(?<=^|\\. )|(?:${LATIN_PERSON}|${LATIN_UNNAMED}|na dile|noile|nahole) )(?:mere? ?fel|mai?ra ?f[ae]la?)${LATIN_BO}`),
  latin(`(?:${LATIN_PERSON}) (?:(?:${LATIN_UNNAMED}) ){0,2}(?:jobai ?(?:kor|d[ie])${LATIN_BO}|gola ?kat${LATIN_BO}|gola ?kete ?${LATIN_DO})`),
];

/* No shop says "তুই" to a customer, so in such a sentence a violent word is enough */
const RUDE_YOU = wordsOf("tui|tor|tore|toke|toder", `(?:তুই|তোর|তোরে|তোকে|তোরা|তোদের)${END}`);
const VIOLENT = [
  bangla(`(?:মেরে|মাইরা|পুড়িয়ে|পিটিয়ে|পুঁতে) (?:ফেল|ফাল|মার)|কুপিয়ে|খুন (?:কর|হবি)|জবাই কর|(?:তোকে|তোরে) (?:${W}){0,2}(?:গুলি|শেষ|গুম) কর`),
  bangla(`(?:গলা|মাথা|রগ|হাত|পা|ঠ্যাং|চোখ|জিভ|কান|নাক|কল্লা) (?:(?:কেটে|ভেঙে|ভেঙ্গে|ভাইঙ্গা|ফাটিয়ে|তুলে|ফেলে) ${DO}|(?:কাট|ফাটা)${BO})|হাড্ডি গুঁ?ড়`),
  bangla(`বোমা মার${BO}|(?:এসিড|অ্যাসিড) মার${BO}|${FIRE}|(?:${FAMILY})(?:টা)?কে (?:${W}){0,3}তুলে (?:আন|নিয়ে যা)${BO}|লাশ (?:ফেল|পড়|নদী|পা)|মরবি|মাগি|মাগী`),
  latin(
    `(?:(?:mere?|mai?ra|puriye|pitiye|pute) ?(?:fel|fal|mar)|kupiye|khun ?(?:kor|hobi)|jobai ?kor|(?:toke|tore) (?:${W}){0,2}(?:guli|shesh|g(?:u|oo)m) ?kor)[a-z]*`,
  ),
  latin(`(?:gola|matha|hat|pa|chokh|jib|kolla) ?(?:(?:kete|venge|bhenge|fatiye|tule|fele) ?${LATIN_DO}|(?:kat|fata)${LATIN_BO})|(?:boma|acid) ?mar${LATIN_BO}`),
  latin(`agun ?(?:lagiye|dhoriye|jaliye) ?${LATIN_GIVE}|(?:${LATIN_FAMILY}) ?ke (?:${W}){0,3}tule ?(?:an|niye ?ja)${LATIN_BO}|morbi|bachbi ?na|magi`),
];

/** Signs between words become one space, so "kill-you" reads like "kill you". Only the end of a sentence stays. */
const calm = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}'’]+/gu, (signs) => (/।|[.!?]\s/u.test(signs) ? ". " : " ")).trim();

const ALWAYS = [...THREATS, ...BLACKMAIL, ...PICTURES, ...ABUSE];
const isIn = (text: string) => (words: RegExp) => words.test(text);

const isThreat = (text: string) =>
  ALWAYS.some(isIn(text)) ||
  (KILLS.some(isIn(text)) && !ANIMALS.test(text)) ||
  text.split(". ").some((sentence) => RUDE_YOU.test(sentence) && VIOLENT.some(isIn(sentence)) && !ANIMALS.test(sentence));

/** A joining sign nobody sees can stand inside a word or between two */
const JOINERS = /[\u200C\u200D]/;

/** A threat, blackmail or abuse, also when it is written in an odd way */
export const isHarmful = (text: string) =>
  (JOINERS.test(text) ? [text, text.split(JOINERS).join(" ")] : [text]).flatMap(readings).some((way) => isThreat(calm(way)));
