const HOUR = 3_600_000;
/** Bangladesh is six hours ahead all year */
const DHAKA = 6 * HOUR;

/** The day it is in Bangladesh, written the way a DATE column wants it: 2027-01-31 */
export const dhakaDay = (time = new Date()) => new Date(time.getTime() + DHAKA).toISOString().slice(0, 10);

/** The moment this month began in Bangladesh */
export const startOfDhakaMonth = (time = new Date()) => new Date(`${dhakaDay(time).slice(0, 7)}-01T00:00:00+06:00`);

/** The moment that day began */
export const startOfDhakaDay = (time = new Date()) => new Date(`${dhakaDay(time)}T00:00:00+06:00`);

const OPENS = 9;
const CLOSES = 21;
/** How long before midnight a campaign has to wait for the next morning */
export const NIGHT = 24 - CLOSES;

/** Campaigns go out from 9 AM to 9 PM in Bangladesh, so nobody is woken up by an offer. */
export function isDaytime(time: Date) {
  const hour = new Date(time.getTime() + DHAKA).getUTCHours();
  return hour >= OPENS && hour < CLOSES;
}

/** How long until calls may go out again, for whoever wants to try then */
export function secondsToMorning(now = new Date()) {
  const opens = startOfDhakaDay(now).getTime() + OPENS * HOUR;
  const next = opens > now.getTime() ? opens : opens + 24 * HOUR;
  return Math.ceil((next - now.getTime()) / 1000);
}

/** The first moment from then on when a phone may ring */
export const nextDaytime = (time: Date) => (isDaytime(time) ? time : new Date(time.getTime() + secondsToMorning(time) * 1000));

/** Some moment on the day a campaign really goes out: one that starts after 9 PM belongs to the next day. */
export const sendingDay = (startAt: Date) => new Date(startAt.getTime() + NIGHT * HOUR);
