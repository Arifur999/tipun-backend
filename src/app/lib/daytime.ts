const HOUR = 3_600_000;
/** Bangladesh is six hours ahead all year */
const DHAKA = 6 * HOUR;

const OPENS = 9;
const CLOSES = 21;

/** Campaigns go out from 9 AM to 9 PM in Bangladesh, so nobody is woken up by an offer. */
export function isDaytime(time: Date) {
  const hour = new Date(time.getTime() + DHAKA).getUTCHours();
  return hour >= OPENS && hour < CLOSES;
}
