// The sorts most watched by me and most watched here (docs/chino, movies and
// shows, change 5.C23). The server orders the titles and counts the viewings;
// the app offers the two sorts where /api/config says `features.most_watched`
// and says each card's number. Pure.

export const MOST_WATCHED_SORTS = [
  { label: 'most watched by me', value: 'watched_by_me' },
  { label: 'most watched here', value: 'watched_here' },
] as const;

export type MostWatchedSort = (typeof MOST_WATCHED_SORTS)[number]['value'];

export function isMostWatched(sort: string | undefined): boolean {
  return MOST_WATCHED_SORTS.some((s) => s.value === sort);
}

/** The filter to ask with: a most watched sort on a server without them is
 *  the order by title. */
export function offeredFilter<F extends { sort?: string }>(filter: F, offered: boolean): F {
  return offered || !isMostWatched(filter.sort) ? filter : { ...filter, sort: undefined };
}

/** A card's number while the grid is in a most watched order: a movie's
 *  viewings, "1 time", "3 times"; a show's average per episode to one
 *  decimal, "1.5 times". Nothing in any other order. */
export function timesLine(sort: string | undefined, type: 'movie' | 'series', times: number | undefined): string | undefined {
  if (!isMostWatched(sort) || times === undefined) return undefined;
  if (type === 'series') return `${times.toFixed(1)} times`;
  return times === 1 ? '1 time' : `${times} times`;
}
