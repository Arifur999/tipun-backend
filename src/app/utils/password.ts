export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

const COMMON = ["password", "123456", "qwerty", "bangladesh", "iloveyou", "admin", "welcome", "tipun"];

/**
 * True for passwords a stranger would try first: a well-known word with a few characters around it,
 * the same few characters over and over, or the person's own number or email.
 */
export function isGuessable(password: string, own: { phone: string; email: string }) {
  const text = password.toLowerCase();
  if (new Set(text).size < 5) return true;
  if ("01234567890123456789".includes(text) || "98765432109876543210".includes(text)) return true;

  const known = [own.phone.slice(3), own.email.toLowerCase().split("@")[0] ?? "", ...COMMON].filter((word) => word.length >= 4);
  const rest = known.reduce((left, word) => left.replaceAll(word, ""), text);
  return rest.length < 6;
}
