import { plain, wordsOf } from "../sms/sms.rules.js";

/** What a threat, blackmail or abuse looks like. Kept narrow on purpose: "kill your hunger" and "bath bomb" are what honest shops write. */
const HARM = [
  // I will kill you, we'll shoot your brother
  wordsOf(
    "(?:i|we)(?:'ll|’ll| will| shall| am going to|'m going to| are going to|'re going to| gonna| can| wanna| want to)? ?(?:kill|murder|shoot|stab|behead|rape|kidnap|burn|butcher) (?:you|u|him|her|them)(?! (?:an?|some|the) )" +
      "|(?:kill|murder|rape|kidnap) your (?:family|wife|husband|son|daughter|father|mother|brother|sister|child|children|kids|baby)" +
      "|you(?:'ll|’ll| will| are going to)? be (?:killed|murdered|shot|raped|kidnapped|beheaded)|you are dead|you're dead|(?:bomb|blow up|burn down) your (?:house|home|shop|office|school|family)" +
      "|(?:leak|publish|post|spread) your (?:nude|nudes|naked|private|sex)[a-z ]*",
    "মেরে ফেল(?:ব|বো|বে|মু|া হবে)|মাইরা ফালা|মাইরা ফেল|খুন কর(?:ব|বো|মু|ে ফেল|া হবে)|খুন হ(?:বি|বেন|য়ে যা)|জবাই কর(?:ব|বো|মু|া হবে)|(?:গলা|মাথা|রগ) কেটে (?:ফেল|দে|নে)|গলা কাট(?:ব|বো|মু)|গুলি কর(?:ব|বো|মু|ে মার|া হবে)|(?:জানে|প্রাণে) মার|লাশ (?:ফেল|পড়বে|বানা|গুম)|(?:হাত|পা|হাত[- ]?পা|ঠ্যাং) (?:ভেঙে|ভেঙ্গে|কেটে|ভাইঙ্গা) (?:দে|ফেল|দি)|ধর্ষণ কর(?:ব|বো|মু|া হবে)|রেপ কর(?:ব|বো|মু)|(?:অপহরণ|কিডন্যাপ) কর(?:ব|বো|মু|া হবে)|(?:এসিড|অ্যাসিড) (?:মার|মেরে|ছুড়|ছুঁড়)|বোমা (?:মার|মেরে|ফাটা)|আগুন (?:লাগিয়ে|জ্বালিয়ে) দে",
  ),
  // The same in Latin letters
  wordsOf(
    "mere? ?fel(?:bo|b|be|mu|um|lam)|mai?ra ?fel(?:bo|mu|um)|khun ?kor(?:bo|b|mu|um)|jobai ?kor(?:bo|b|mu|um)|gola ?kat(?:bo|b|mu|um)|gol[ai] ?kete|guli ?kor(?:bo|b|mu|um)|jane ?mar(?:bo|e|mu|um)|lash ?(?:fel|porbe|goom|gum)[a-z]*|(?:hat|pa|hat ?pa) ?(?:v|bh)en[gn]e? ?(?:dibo|debo|felbo)|dhorshon ?kor(?:bo|b|mu)|rape ?kor(?:bo|b|mu)|opohoron ?kor(?:bo|b)|kidnap ?kor(?:bo|b|mu)|acid ?mar(?:bo|b|mu)|boma ?mar(?:bo|b|mu)",
    "(?!)",
  ),
  // Pay, or else
  /(?:টাকা|চাঁদা|পেমেন্ট)[^।.!?\n]{0,40}(?:না দিলে|না দেন|না পাঠালে)[^।!?\n]{0,60}(?:মার(?:ব|বো|মু)|দেখে নি?ে?(?:ব|বো)|তুলে (?:নিব|নেব|আন)|খবর আছে|ভাইরাল|ছড়িয়ে|ফাঁস|পরিণতি)/u,
  /(?:ছবি|ভিডিও)[^।!?\n]{0,40}(?:ছড়িয়ে দে(?:ব|বো)|ছড়িয়ে দিব|ফাঁস কর(?:ব|বো)|ফাঁস করে দে)/u,
  /(?:taka|money|chada|chanda)[^.!?\n]{0,40}(?:na dile|na diley|or else|otherwise)[^!?\n]{0,60}(?:marbo|mere|dekhe nibo|viral|leak|tule|publish|consequence)/iu,
  // Abuse nobody writes to a customer
  wordsOf(
    "madar ?ch?od|motherfucker|fuck you|f+u+c+k+ (?:u|off)|kutta?r ba(?:cc|ch|chch)ha?|shu(?:o|w)?or(?:er|r) ba(?:cc|ch|chch)ha?|haram(?:jada|zada|jadi|zadi)|khanki|beshya magi|son of a bitch",
    "মাদারচোদ|চুদ|চোদা|চোদন|খানকি|কুত্তার বাচ্চা|(?:শুয়োর|শুয়ার|শুওর|শূকর)ের বাচ্চা|হারামজাদ|হারামির বাচ্চা|বেশ্যা মাগি",
  ),
];

/** A threat, blackmail or abuse. The same letters written in odd ways count as well. */
export const isHarmful = (text: string) => {
  const clean = plain(text).replace(/[\s_*]+/g, " ");
  return HARM.some((words) => words.test(clean));
};
