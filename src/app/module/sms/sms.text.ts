/** The letters an SMS holds 160 of. Everything else, Bangla too, makes it a 70-letter SMS. */
const SMALL = new Set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà");
/** These take the room of two */
const DOUBLE = new Set("^{}\\[~]|€");

/** How many SMS a text costs. A text that does not fit into one is cut into parts, and each part loses a little room. */
export function countParts(text: string) {
  const letters = [...text];
  const small = letters.every((letter) => SMALL.has(letter) || DOUBLE.has(letter));
  const size = small ? letters.length + letters.filter((letter) => DOUBLE.has(letter)).length : text.length;
  const [single, part] = small ? [160, 153] : [70, 67];
  return size <= single ? 1 : Math.ceil(size / part);
}

/** The two places a text can have. The Bangla panel writes them in Bangla. */
const NAME = "\\{(?:name|নাম)\\}";
const LINK = "\\{(?:link|লিংক)\\}";

export const hasLink = (text: string) => new RegExp(LINK).test(text);

/** Takes the place of the name out, with the spaces in front of it. Not with one pattern, which gets slow on a text full of spaces. */
function withoutName(text: string) {
  const pieces = text.replace(new RegExp(`^\\s*${NAME}[\\s,!।:]*`), "").split(new RegExp(NAME));
  const last = pieces.pop();
  return [...pieces.map((piece) => piece.trimEnd()), last].join("");
}

/** Puts the person's name and link into the text. Someone without a name gets "Dear, your order" instead of "Dear , your order". */
export function fillIn(text: string, { name, link }: { name: string | null; link: string }) {
  return (name ? text : withoutName(text)).replace(new RegExp(`${NAME}|${LINK}`, "g"), (place) => (hasLink(place) ? link : (name ?? "")));
}
