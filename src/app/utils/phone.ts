const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";

export const toEnglishDigits = (text: string) => text.replace(/[০-৯]/g, (digit) => String(BANGLA_DIGITS.indexOf(digit)));

/** Turns 01712-345678, +880 1712 345678 or ০১৭১২৩৪৫৬৭৮ into +8801712345678. Anything that is not a Bangladeshi mobile gives null. */
export function normalizePhone(input: string): string | null {
  const digits = toEnglishDigits(input).replace(/[\s()-]/g, "");
  const match = /^(?:\+?88)?(01[3-9]\d{8})$/.exec(digits);
  return match ? `+88${match[1]}` : null;
}

/** What we show of a number to someone who has not finished logging in: 017•••••678 */
export const maskPhone = (phone: string) => `${phone.slice(3, 6)}•••••${phone.slice(-3)}`;
