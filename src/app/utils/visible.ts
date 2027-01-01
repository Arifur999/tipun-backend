/** Letters that look like an empty space */
const BLANKS = /[\u115F\u1160\u2800\u3164\uFFA0]/g;
/** Signs nobody sees. The ones that join Bangla letters and emojis may stay. */
const HIDDEN = /(?!\u200C|\u200D|\p{Variation_Selector})\p{Default_Ignorable_Code_Point}/gu;

/** Leaves only what a person sees, so what we check is what people read. Hidden signs often come along when a text is copied. */
export const visible = (text: string) => text.replace(BLANKS, " ").replace(HIDDEN, "");

/** The same letters written in odd ways, and invisible ones between them, are an old trick */
export const plain = (text: string) =>
  visible(text)
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "");
