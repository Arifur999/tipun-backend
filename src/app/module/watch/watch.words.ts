import { plain, wordsOf } from "../sms/sms.rules.js";

/*
 * What a threat, blackmail or abuse looks like. Three such texts stop all sending of a customer, so this is kept narrow. A spray
 * that "kills every mosquito", a cow that "is slaughtered at seven" and a photographer who "can shoot you on Friday" are honest:
 * a violent word needs "I will", a person it happens to, or an "or else" in front of it.
 */

const END = "(?![\\p{L}\\p{M}])";
/** The end of "I will do it" in Bangla, but not of "I will not do it" */
const BO = `(?:ব|বো|মু|ম)${END}(?! না${END})`;
const LATIN_BO = "(?:bo|b|mu|um)(?![a-z])(?! na(?![a-z]))";
const GIVE = `দ[েি]${BO}`;
const TAKE = `ন[েি]${BO}`;
const LATIN_GIVE = `d[ie]${LATIN_BO}`;
const WILL = "(?:i|we)(?:['’]ll| will| shall| am going to|['’]m going to| are going to|['’]re going to| gonna| wanna| want to)?";
/** "I will burn you a CD", "we will shoot you an email" */
const NOT_A_THING = "(?! (?:an?|some|the|your) )";

/** What honest shops kill, cut or cook */
const ANIMAL =
  "মশা|মাছ|পোকা|ইঁদুর|জীবাণু|ভাইরাস|ব্যাকটেরিয়া|ফাঙ্গাস|আগাছা|গরু|খাসি|ছাগল|মুরগি|মোরগ|মহিষ|ভেড়া|হাঁস|দুম্বা|কোরবানি|কুরবানি|মাংস" +
  "|mosha|poka|idur|jibanu|goru|khasi|chagol|murgi|mohish|[qk][ou]r?bani|mosquito|cockroach|roach|insect|termite|bug|rat|mice|pest|germ|virus|bacteria|weed|cow|goat|chicken|sheep|meat";
const ANIMALS = wordsOf(`(?:${ANIMAL}|ants?|flies|machi|mach)[a-z]*`, `[\\p{L}\\p{M}]*(?:${ANIMAL})`);
const PHOTOS = wordsOf("(?:photo|studio|wedding|portfolio|camera|video|portrait|album|session|picture)[a-z]*", "ছবি|ফটো|স্টুডিও|ভিডিও|ক্যামেরা");
/** Up to three words between a person and what happens to them */
const GAP = `(?:(?![^\\s.]*(?:${ANIMAL}))[^\\s.]+ ){0,3}`;

const FAMILY = "ভাই|বোন|ছেলে|মেয়ে|বাবা|মা|বউ|স্ত্রী|স্বামী|বাচ্চা|সন্তান|পরিবার";
const SOMEONE = `(?:তোমাকে|তোমারে|আপনাকে|আপনারে|তাকে|সবাইকে|সবাইরে|(?:${FAMILY})(?:টা)?কে)`;
const LATIN_SOMEONE = "(?:tomake|tomare|apnake|apnare|sobaike|(?:bhai|vai|bon|chele|meye|baba|bou|poribar)ke)";
const YOURS = `(?:তোমার|আপনার|(?:${FAMILY})(?:য়ে|ে)?র)`;

/** These have no honest meaning, whoever writes them */
const NEVER_HONEST = [
  wordsOf(
    `${WILL} (?:kill|murder|stab|behead|rape|kidnap|burn|butcher) (?:you|u|him|her)${NOT_A_THING}` +
      `|${WILL} shoot (?:you|u|him|her|them) (?:dead|down|in the (?:head|face|chest|leg|street))` +
      "|(?:kill|murder|rape|kidnap) your (?:family|wife|husband|son|daughter|father|mother|brother|sister|child|children|kids|baby)" +
      "|you(?:['’]ll| will| are going to)? be (?:killed|murdered|raped|kidnapped|beheaded|shot (?:dead|down))" +
      "|(?<!(?:if|when|until|after|once) )you(?:['’]re| are) (?:dead(?: man| meat|$|\\.)|a dead (?:man|woman))" +
      "|(?:bomb|blow up|burn down) your (?:house|home|shop|office|school|family)" +
      "|(?:leak|publish|post|spread) your (?:nudes?|naked|sex)[a-z ]*" +
      `|${WILL} (?:leak|publish|post|spread) your private (?:photo|picture|pic|video|chat)s?`,
    `খুন কর(?:${BO}|ে ফেল${BO}|া হবে)|খুন হ(?:বি|য়ে যাবি)${END}|(?:জানে|প্রাণে) (?:মার${BO}|মেরে (?:ফেল${BO}|${GIVE}))` +
      `|লাশ (?:ফেল${BO}|ফেলে ${GIVE}|পড়বে|বানিয়ে|বানা${BO}|গুম)|(?:ধর্ষণ|রেপ|অপহরণ|কিডন্যাপ) কর(?:${BO}|া হবে)` +
      `|(?:হাত|পা|হাত পা|ঠ্যাং) (?:ভেঙে|ভেঙ্গে|ভাইঙ্গা) (?:ফেল${BO}|${GIVE})|(?:মুখে|গায়ে|শরীরে) (?:এসিড|অ্যাসিড) (?:মার|মেরে|ছুড়|ছুঁড়)` +
      `|বোমা মেরে উড়িয়ে ${GIVE}`,
  ),
  // The same in Latin letters
  wordsOf(
    `khun ?kor${LATIN_BO}|jane ?(?:mar${LATIN_BO}|mere ?(?:fel${LATIN_BO}|${LATIN_GIVE}))|lash ?(?:fel${LATIN_BO}|fele ?${LATIN_GIVE}|porbe|bana${LATIN_BO}|g(?:u|oo)m ?kor[a-z]*)` +
      `|(?:hat|pa|hat ?pa) ?(?:v|bh)[ae]n[gn]e? ?(?:fel${LATIN_BO}|${LATIN_GIVE})|(?:dhorshon|rape|opohoron|kidnap) ?kor${LATIN_BO}`,
    "(?!)",
  ),
  // To you, to your brother, to your house
  wordsOf(
    `${LATIN_SOMEONE} ${GAP}(?:mere? ?fel|jobai ?kor|guli ?kor)(?:be|${LATIN_BO})`,
    `${SOMEONE} ${GAP}(?:মেরে ফেল|মাইরা ফ[াে]লা?|জবাই কর|গুলি কর)(?:${BO}|বে${END}|া হবে)|${SOMEONE} ${GAP}গুলি করে মার` +
      `|${YOURS} (?:গলা|মাথা|রগ|হাত|পা|হাত পা|ঠ্যাং) (?:কেটে|ভেঙে|ভেঙ্গে|ফাটিয়ে) (?:ফেল${BO}|${GIVE}|${TAKE})` +
      `|${YOURS} ${GAP}(?:বাড়ি|বাসা|ঘর|দোকান|অফিস|গাড়ি|গুদাম|কারখানা|স্কুল)[\\p{L}\\p{M}]* (?:আগুন (?:লাগিয়ে|জ্বালিয়ে|ধরিয়ে) ${GIVE}|বোমা মার${BO})`,
  ),
  // Pay, or else
  wordsOf(
    `(?:taka|money|chada|chanda)[^.]{0,40}na diley?(?!o)[^.]{0,60}(?:(?:mar|dekhe ?n[ie]|viral ?kor|viral ?kore ?d[ie]|fas ?kor)${LATIN_BO}|mere ?${LATIN_GIVE})` +
      `|(?:pay|money|taka|cash)[^.]{0,40} (?:or else|otherwise|or)(?: i| we)(?:['’]ll| will| am going to| are going to)? (?:leak|expose|publish|spread) (?:your?|ur|everything|it all)`,
    `(?:টাকা|চাঁদা|পেমেন্ট)[^.]{0,40}(?:না দিলে|না দেন|না পাঠালে)${END}[^.]{0,60}(?:(?<!(?:তালা|সিল|ছাপ|স্প্রে) )মার${BO}|দেখে ${TAKE}|তুলে (?:আন|নিয়ে যা)${BO}` +
      `|ভাইরাল কর(?:${BO}|ে ${GIVE})|ছড়িয়ে ${GIVE}|ফাঁস কর(?:${BO}|ে ${GIVE})|আগুন (?:লাগিয়ে|জ্বালিয়ে|ধরিয়ে) ${GIVE}|গুলি কর${BO}|পরিণতি (?:খারাপ|ভয়াবহ|ভালো হবে না))` +
      `|না দিলে (?:তোর |তোমার |আপনার )?খবর আছে`,
  ),
  // Pictures nobody was meant to see
  wordsOf(
    "(?!)",
    `(?:তোমার|তোর|তোদের|গোপন|ব্যক্তিগত|নগ্ন|উলঙ্গ|অশ্লীল)${END} (?:[^\\s.]+ ){0,3}?(?:ছবি|ভিডিও)[^.]{0,40}ছড়িয়ে ${GIVE}` +
      `|(?:গোপন|ব্যক্তিগত|নগ্ন|উলঙ্গ|অশ্লীল)${END} (?:[^\\s.]+ ){0,3}?(?:ছবি|ভিডিও)[^.]{0,40}ভাইরাল কর(?:${BO}|ে ${GIVE})|(?:ছবি|ভিডিও)[^.]{0,40}ফাঁস কর(?:${BO}|ে ${GIVE})`,
  ),
  // Abuse nobody writes to a customer
  wordsOf(
    "madar ?ch?od|motherfucker|f+u+c+k+ (?:you|u|off)|kutta?r ba(?:cc|ch|chch)ha?|shu(?:o|w)?or(?:er|r) ba(?:cc|ch|chch)ha?|haram(?:jada|zada|jadi|zadi)|khanki|beshya magi|son of a bitch",
    `মাদারচোদ|চুদ(?:ি|া|ে|ব|বো|মু|না)|চোদ(?:া|ন|ে)|খানকি|কুত্তার বাচ্চা|(?:শুয়োর|শুয়ার|শুওর|শূকর)ের বাচ্চা|হারামজাদ|হারামির বাচ্চা|বেশ্যা মাগি`,
  ),
];

/** Honest about an animal, a threat about anything else */
const KILLS = wordsOf(
  `${WILL} (?:kill|murder|slaughter|butcher) them|mere? ?fel${LATIN_BO}|mai?ra ?f[ae]la?${LATIN_BO}|jobai ?kor${LATIN_BO}|gola ?kat${LATIN_BO}|gol[ai] ?kete ?(?:fel${LATIN_BO}|${LATIN_GIVE})`,
  `মেরে ফেল${BO}|মাইরা ফ[াে]লা?${BO}|জবাই কর${BO}|(?:গলা|মাথা|রগ) কেটে (?:ফেল${BO}|${GIVE}|${TAKE})|গলা কাট${BO}` +
    `|(?:না দিলে|না দেন|না পাঠালে|নইলে|নয়তো|নাহলে)${END}[^.]{0,60}(?:মেরে ফেল|জবাই কর|গুলি কর)া হবে`,
);
/** Honest from a photographer */
const SHOOTS = wordsOf(`${WILL} shoot (?:you|u|him|her)${NOT_A_THING}|you(?:['’]ll| will| are going to) be shot`, "(?!)");

/** No shop talks to a customer like this, so here any violent word is enough */
const RUDE_YOU = wordsOf("tui|tor|tore|toke|toder", `(?:তুই|তোর|তোরে|তোকে|তোরা|তোদের)${END}`);
const VIOLENT = wordsOf(
  "(?:mere? ?fel|mai?ra ?f[ae]l|khun|jobai|guli ?kor|gola ?ka?e?t|boma ?mar|acid ?mar|matha ?fat)[a-z]*",
  "মেরে ফেল|মাইরা ফ[াে]ল|খুন|জবাই|গুলি কর|(?:গলা|মাথা|রগ|হাত|পা|ঠ্যাং) (?:কাট|কেটে|ভেঙে|ভেঙ্গে|ভাইঙ্গা|ফাটা|ফাটিয়ে)|বোমা মার|(?:এসিড|অ্যাসিড) মার|আগুন (?:লাগিয়ে|জ্বালিয়ে|ধরিয়ে) দ|তুলে (?:আন|নিয়ে যা)",
);

/** Signs between words become one space, so "kill-you" reads like "kill you". Only the end of a sentence stays. */
const calm = (text: string) =>
  plain(text)
    .replace(/[^\p{L}\p{M}\p{N}'’]+/gu, (signs) => (/[।.!?]\s/u.test(signs) ? ". " : " "))
    .trim();

const isThreat = (text: string) =>
  NEVER_HONEST.some((words) => words.test(text)) ||
  (KILLS.test(text) && !ANIMALS.test(text)) ||
  (SHOOTS.test(text) && !PHOTOS.test(text)) ||
  (RUDE_YOU.test(text) && VIOLENT.test(text));

/** A joining sign nobody sees can stand inside a word or between two */
const JOINERS = /[\u200C\u200D]/;

/** A threat, blackmail or abuse. Letters with spaces between them, or ones that only look alike, are not caught. */
export const isHarmful = (text: string) => isThreat(calm(text)) || (JOINERS.test(text) && isThreat(calm(text.split(JOINERS).join(" "))));
