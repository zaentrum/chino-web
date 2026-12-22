// What the filter bar of movies and shows narrows a list by (docs/chino,
// browse 5.7; 5.C1), what that asks of the server, and its count. Pure:
// browse.test.ts runs it under node --test.

import { BROWSE_WORDS } from './chromeWords.ts';

export type BrowseSort = 'title' | 'newest' | 'rating' | 'year';

/** What the person set in the bar. Nothing set is no field: the list as the
 *  view starts, by title. */
export interface BrowseQuery {
  search?: string;
  genres?: string[];
  yearMin?: number;
  yearMax?: number;
  sort?: BrowseSort;
}

/** What a list of chino-api's is asked for (hooks/useItems.ts). */
export interface BrowseFilter {
  /** Several: a title of any of them. */
  genres?: string[];
  /** The titles whose name holds it, whatever the capitals. */
  titleContains?: string;
  yearMin?: number;
  yearMax?: number;
  ratingMin?: number;
  sort?: BrowseSort;
  // Home-only: when true, append `&unwatched=true` so chino-api hides
  // titles the user has finished and backfills from later pages to keep
  // a Home rail at `limit` fresh items. Left unset (and so omitted) by
  // the Browse grids / Search so watched titles stay findable for a
  // rewatch.
  unwatched?: boolean;
}

/** decade's choices after "all", newest first, each by its word. */
export const DECADES: readonly { value: string; yearMin?: number; yearMax: number }[] = [
  { value: BROWSE_WORDS.decades[0], yearMin: 2020, yearMax: 2099 },
  { value: BROWSE_WORDS.decades[1], yearMin: 2010, yearMax: 2019 },
  { value: BROWSE_WORDS.decades[2], yearMin: 2000, yearMax: 2009 },
  { value: BROWSE_WORDS.decades[3], yearMin: 1990, yearMax: 1999 },
  { value: BROWSE_WORDS.decades[4], yearMin: 1980, yearMax: 1989 },
  // Every year before 1980 (5.7.1): no first year.
  { value: BROWSE_WORDS.decades[5], yearMax: 1979 },
];

/** The decade set, by its value; "" is all. */
export function decadeOf(q: BrowseQuery): string {
  return DECADES.find((d) => d.yearMin === q.yearMin && d.yearMax === q.yearMax)?.value ?? '';
}

export function withDecade(q: BrowseQuery, value: string): BrowseQuery {
  const d = DECADES.find((x) => x.value === value);
  return { ...q, yearMin: d?.yearMin, yearMax: d?.yearMax };
}

/** Whether the search or a filter narrows the list. The sort is an order, not
 *  a filter (5.7.2). */
export function isFiltered(q: BrowseQuery): boolean {
  return !!(q.search?.trim() || q.genres?.length || q.yearMin || q.yearMax);
}

/** After clear all: the search empty, every filter back, the sort as it was. */
export function cleared(q: BrowseQuery): BrowseQuery {
  return q.sort ? { sort: q.sort } : {};
}

/** What the list is asked for. Nothing set leaves nothing to ask for, so two
 *  queries that ask the same are one list (lib/paging.ts keys on it). */
export function browseFilter(q: BrowseQuery): BrowseFilter {
  return {
    genres: q.genres?.length ? q.genres : undefined,
    titleContains: q.search?.trim() || undefined,
    yearMin: q.yearMin,
    yearMax: q.yearMax,
    sort: q.sort,
  };
}

/** The filter's parameters of GET /api/v1/items; genre once for each. */
export function filterParams(params: URLSearchParams, f: BrowseFilter): void {
  for (const genre of f.genres ?? []) params.append('genre', genre);
  if (f.titleContains) params.set('title_contains', f.titleContains);
  if (f.yearMin) params.set('year_min', String(f.yearMin));
  if (f.yearMax) params.set('year_max', String(f.yearMax));
  if (f.ratingMin) params.set('rating_min', String(f.ratingMin));
  if (f.sort) params.set('sort', f.sort);
  if (f.unwatched) params.set('unwatched', 'true');
}

/**
 * The bar's count (5.7.1, 5.11): "10" while nothing filters, "9 of 10" while
 * the filters leave nine of the view's ten. `total` is the server's for what
 * is shown, `viewTotal` for the view unfiltered; without the figures it
 * needs, no count.
 */
export function countText(q: BrowseQuery, total: number | undefined, viewTotal: number | undefined): string | undefined {
  if (total === undefined) return undefined;
  const written = (n: number) => n.toLocaleString('en');
  if (!isFiltered(q)) return written(total);
  if (viewTotal === undefined) return undefined;
  return `${written(total)} ${BROWSE_WORDS.of} ${written(viewTotal)}`;
}
