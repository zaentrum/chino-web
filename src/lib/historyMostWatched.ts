// The watch history's most watched (docs/chino, settings 16.5.1, change
// 16.C32): each title once, by its viewings in a period, the most first. The
// server ranks and counts, in the viewer's time zone, and the app offers the
// choice only where /api/config says `features.history_most_watched`. Pure:
// historyMostWatched.test.ts runs it under node --test.

import type { HistoryKind } from './historyMonths.ts';
import { timesLine } from './mostWatched.ts';
import { dayWords } from './viewings.ts';

export type HistoryView = 'date' | 'most';
export type HistoryPeriod = 'this_year' | 'last_year' | 'all_time';

export const HISTORY_VIEWS: readonly { value: HistoryView; label: string }[] = [
  { value: 'date', label: 'by date' },
  { value: 'most', label: 'most watched' },
];

export const HISTORY_PERIODS: readonly { value: HistoryPeriod; label: string }[] = [
  { value: 'this_year', label: 'this year' },
  { value: 'last_year', label: 'last year' },
  { value: 'all_time', label: 'all time' },
];

/** Titles asked for at a time (chino-api takes 1 to 200). */
export const MOST_WATCHED_PAGE = 60;

export function mostWatchedPath(period: HistoryPeriod, kind: HistoryKind, zone: string, limit: number, offset: number): string {
  return `/api/v1/me/viewings/most-watched?period=${period}&kind=${kind}&tz=${encodeURIComponent(zone)}&limit=${limit}&offset=${offset}`;
}

/** A title's number, said as on a most watched card (5.C23): a movie's
 *  viewings, "1 time", "3 times"; a show's to one decimal, "1.5 times". */
export function timesWatched(type: string, times: number | undefined): string | undefined {
  return timesLine('watched_by_me', type === 'series' ? 'series' : 'movie', times);
}

/** "last 5 nov 2026": the day of the last viewing in the period. The stamp
 *  comes in the viewer's zone, so its date part is the day. */
export function lastWatched(stamp: string | undefined): string | undefined {
  return stamp ? `last ${dayWords(stamp.slice(0, 10))}` : undefined;
}
