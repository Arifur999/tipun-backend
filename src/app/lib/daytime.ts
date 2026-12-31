const HOUR = 3_600_000;
/** Bangladesh is six hours ahead all year */
const DHAKA = 6 * HOUR;

/** The day it is in Bangladesh, written the way a DATE column wants it: 2027-01-31 */
export const dhakaDay = (time = new Date()) => new Date(time.getTime() + DHAKA).toISOString().slice(0, 10);

/** The moment that day began */
export const startOfDhakaDay = (time = new Date()) => new Date(`${dhakaDay(time)}T00:00:00+06:00`);

const OPENS = 9;
const CLOSES = 21;

/** Campaigns go out from 9 AM to 9 PM in Bangladesh, so nobody is woken up by an offer. */
export function isDaytime(time: Date) {
  const hour = new Date(time.getTime() + DHAKA).getUTCHours();
  return hour >= OPENS && hour < CLOSES;
}
