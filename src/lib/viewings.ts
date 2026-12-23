// How many times a title was watched, and when (docs/chino, title actions,
// change 6.C27): what chino-api answers for a title, and the words a title's
// page and an episode row say of it. The server works out the numbers and the
// days, in the viewer's time zone; the app counts nothing. Pure:
// viewings.test.ts runs it under node --test.

/** How often, and the days ("YYYY-MM-DD"), newest first, as the server has them. */
export interface Watched {
  count: number;
  days: string[];
}

/** A title's answer: a movie's or an episode's viewings, or a show's full
 *  run-throughs, with each episode's viewings by its id. */
export interface Viewings extends Watched {
  episodes?: Record<string, Watched>;
}

export function viewingsPath(itemId: string, zone: string): string {
  return `/api/v1/me/items/${encodeURIComponent(itemId)}/viewings?tz=${encodeURIComponent(zone)}`;
}

/** A movie or an episode: "watched once", "watched 3 times". */
export function watchedTimes(count: number): string {
  return count === 1 ? 'watched once' : `watched ${count} times`;
}

/** A show: "watched through once", "watched through 2 times". */
export function watchedThrough(count: number): string {
  return count === 1 ? 'watched through once' : `watched through ${count} times`;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "2026-11-05" -> "5 nov 2026". Read from the day as written: it is already
 *  the viewer's day, and no clock or zone moves it. */
export function dayWords(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : day;
}
