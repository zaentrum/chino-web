// The watch history on a page of its own, opened from the avatar's menu
// (docs/chino, 16.5.1, change 16.C29): a collapsible heading for each year
// with its total, in it one for each month with its count, a choice of all,
// movies or shows, and a month's entries that load in pages once it is
// expanded. chino-api answers the months with their counts
// (`GET /api/v1/me/viewings/months`) and a month's entries, one row for each
// viewing (`GET /api/v1/me/viewings`), both under the choice and the viewer's
// time zone: a month and a day are those of that zone. Pure:
// historyMonths.test.ts runs it under node --test.

export type HistoryKind = 'all' | 'movies' | 'shows';

/** The choice above the list, in its order, in the words of 16.C29. */
export const HISTORY_KINDS: { value: HistoryKind; label: string }[] = [
  { value: 'all', label: 'all' },
  { value: 'movies', label: 'movies' },
  { value: 'shows', label: 'shows' },
];

/** The page's title and the avatar's entry (16.9, "watch history"). */
export const HISTORY_WORDS = {
  title: 'watch history',
  /** Where nothing was ever watched (16.8). */
  empty: 'nothing watched yet',
  emptyHint: 'A movie or an episode shows here once you finish it, or mark it as watched.',
  /** A choice that matches nothing (16.8). */
  noMatch: 'nothing matches this choice',
  /** A month that couldn't load, with its button (16.8). */
  monthFailed: "couldn't load this month",
  /** The history itself couldn't load (16.8). */
  failed: "couldn't load your watch history",
} as const;

/** Entries asked for at a time inside one month (chino-api takes 1 to 200). */
export const HISTORY_PAGE = 100;

export interface MonthCount {
  /** "2026-11": the calendar month in the viewer's zone. */
  month: string;
  count: number;
}

/** The viewer's IANA time zone, as the browser has it. */
export function viewerZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function monthsPath(kind: HistoryKind, zone: string): string {
  return `/api/v1/me/viewings/months?kind=${kind}&tz=${encodeURIComponent(zone)}`;
}

export function monthItemsPath(kind: HistoryKind, zone: string, month: string, limit: number, offset: number): string {
  return `/api/v1/me/viewings?month=${month}&kind=${kind}&tz=${encodeURIComponent(zone)}&limit=${limit}&offset=${offset}`;
}

/** The month a moment falls in, in `zone`: "2026-12". */
export function currentMonth(now: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}`;
}

// Written out, as the app writes its dates elsewhere.
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "2026-11" -> "November 2026". */
export function monthHeading(month: string): string {
  const m = Number(month.slice(5, 7));
  return `${MONTH_NAMES[m - 1] ?? month.slice(5, 7)} ${month.slice(0, 4)}`;
}

/** A heading and its count: "2026 (142)", "November 2026 (12)". */
export function countHeading(label: string, count: number): string {
  return `${label} (${count})`;
}

/** The day of the month an entry's stamp names, in the viewer's zone: the
 *  stamp comes in the zone's own offset ("2026-11-05T21:30:00+01:00"), so the
 *  date part is the day, never the UTC one. Null where it names none. */
export function dayOfMonth(stamp: string | null | undefined): number | null {
  const m = /^\d{4}-\d{2}-(\d{2})T/.exec(stamp ?? '');
  if (!m) return null;
  const day = Number(m[1]);
  return day >= 1 && day <= 31 ? day : null;
}

// ─── years and months ────────────────────────────────────────────────────────

export interface YearGroup {
  year: string;
  /** The sum of its months' counts. */
  count: number;
  months: MonthCount[];
}

/** The months grouped by year, newest first (as they come), each year with the
 *  sum of its months' counts. */
export function yearGroups(months: readonly MonthCount[]): YearGroup[] {
  const groups: YearGroup[] = [];
  for (const m of months) {
    const year = m.month.slice(0, 4);
    let g = groups.find((x) => x.year === year);
    if (!g) groups.push((g = { year, count: 0, months: [] }));
    g.count += m.count;
    g.months.push(m);
  }
  return groups;
}

/** What is open: years and months, by their keys ("2026", "2026-11"). */
export interface Expansion {
  years: Record<string, true>;
  months: Record<string, true>;
}

/** What the page opens with: the current year with its current month; where
 *  the history has nothing in the current month, the newest year with its
 *  newest month. `current` is the month now in the viewer's zone; `months`
 *  newest first. */
export function defaultExpansion(months: readonly MonthCount[], current: string): Expansion {
  const open = months.find((m) => m.month === current) ?? months[0];
  if (!open) return { years: {}, months: {} };
  return { years: { [open.month.slice(0, 4)]: true }, months: { [open.month]: true } };
}

export const isYearOpen = (e: Expansion, year: string): boolean => e.years[year] === true;
export const isMonthOpen = (e: Expansion, month: string): boolean => e.months[month] === true;

function flipped(on: Record<string, true>, key: string): Record<string, true> {
  const next = { ...on };
  if (next[key]) delete next[key];
  else next[key] = true;
  return next;
}

export const toggleYear = (e: Expansion, year: string): Expansion => ({ ...e, years: flipped(e.years, year) });
export const toggleMonth = (e: Expansion, month: string): Expansion => ({ ...e, months: flipped(e.months, month) });

/** The months in view: expanded, inside an expanded year. A month inside a
 *  collapsed year keeps its own state but is not in view. */
export function visibleMonths(months: readonly MonthCount[], e: Expansion): string[] {
  return months.filter((m) => isMonthOpen(e, m.month) && isYearOpen(e, m.month.slice(0, 4))).map((m) => m.month);
}

/** What the person expanded or collapsed, with the months it was for. */
export interface StoredExpansion {
  for: MonthCount[];
  expansion: Expansion;
}

/** The expansion for `months` and the months in view under it, from one
 *  place: what the person stored where it was for these very months, else the
 *  default. A new list of months (another choice) never inherits the old. */
export function expansionFor(
  months: MonthCount[],
  stored: StoredExpansion | null,
  current: string,
  base: MonthCount[] | null = null,
): { expansion: Expansion; open: string[] } {
  // `base` is the months of the start the page is in: a soft reload (16.C31)
  // gives a new list of months with the same base, and keeps what was stored.
  const expansion = stored && stored.for === (base ?? months) ? stored.expansion : defaultExpansion(months, current);
  return { expansion, open: visibleMonths(months, expansion) };
}

/** What the page says in the place of the list (16.8): nothing at all ever
 *  watched, a choice that matches nothing, or null where there are months. */
export function emptyState(kind: HistoryKind, months: readonly MonthCount[]): 'nothing-watched' | 'no-match' | null {
  if (months.length > 0) return null;
  return kind === 'all' ? 'nothing-watched' : 'no-match';
}

// ─── what has been asked, and what came back ─────────────────────────────────

export interface MonthRows<T> {
  items: T[];
  /** A page of it is on its way. */
  loading: boolean;
  /** Its last page failed: nothing more is asked for until it is retried. */
  failed: Error | null;
  /** Its last page came back short: nothing further to ask for. */
  complete: boolean;
}

export interface HistoryState<T> {
  /** The choice and zone the state is for: nothing of another's is in it. */
  key: string;
  /** Which start of the page the state belongs to: an answer asked for under
   *  an older start is dropped. */
  generation: number;
  /** The months newest first, or null until chino-api has answered. */
  months: MonthCount[] | null;
  /** The months as the start of the page first got them: a soft reload
   *  changes `months` and leaves this, so the expansion is kept. */
  base?: MonthCount[] | null;
  /** Why the months couldn't load. */
  error: Error | null;
  rows: Record<string, MonthRows<T>>;
}

export const historyKey = (kind: HistoryKind, zone: string): string => `${kind}|${zone}`;

export function freshHistory<T>(key: string, generation = 0): HistoryState<T> {
  return { key, generation, months: null, error: null, rows: {} };
}

const mine = <T>(s: HistoryState<T>, key: string, generation: number): boolean =>
  s.key === key && s.generation === generation;

const rowsOf = <T>(s: HistoryState<T>, month: string): MonthRows<T> =>
  s.rows[month] ?? { items: [], loading: false, failed: null, complete: false };

export function monthsLoaded<T>(s: HistoryState<T>, key: string, generation: number, months: MonthCount[]): HistoryState<T> {
  return mine(s, key, generation) ? { ...s, months, base: months, error: null } : s;
}

/** The pages to read again for a month that holds `loaded` entries: as many
 *  as it has taken, at least one. */
export function refreshOffsets(loaded: number, pageSize: number): number[] {
  return Array.from({ length: Math.max(1, Math.ceil(loaded / pageSize)) }, (_, i) => i * pageSize);
}

/** The months to read again with their viewings: the open ones that hold entries. */
export function monthsToRefresh<T>(s: HistoryState<T>, open: string[]): string[] {
  return open.filter((m) => (s.rows[m]?.items.length ?? 0) > 0);
}

/** A soft reload (16.C31) came back: the months with their counts and the
 *  viewings of the months read again, put in at once - no skeleton, the
 *  months' expansion untouched. A month that has gone is dropped; one not
 *  read again is asked for afresh when it is opened. */
export function softLoaded<T>(
  s: HistoryState<T>,
  key: string,
  generation: number,
  months: MonthCount[],
  refreshed: Record<string, T[]>,
): HistoryState<T> {
  if (!mine(s, key, generation)) return s;
  const rows: Record<string, MonthRows<T>> = {};
  for (const { month } of months) {
    const items = refreshed[month];
    if (items) rows[month] = { items, loading: false, failed: null, complete: false };
  }
  return { ...s, months, base: s.base ?? s.months, error: null, rows };
}

export function monthsFailed<T>(s: HistoryState<T>, key: string, generation: number, error: Error): HistoryState<T> {
  return mine(s, key, generation) ? { ...s, error } : s;
}

/** The offset of the page to ask for in a month of `count` entries: null while
 *  one is on its way, after a failure (until retried), once it is whole. */
export function nextOffset<T>(s: HistoryState<T>, month: string): number | null {
  const count = s.months?.find((m) => m.month === month)?.count;
  if (count === undefined) return null;
  const r = rowsOf(s, month);
  if (r.loading || r.failed || r.complete || r.items.length >= count) return null;
  return r.items.length;
}

export function pageRequested<T>(s: HistoryState<T>, key: string, generation: number, month: string): HistoryState<T> {
  if (!mine(s, key, generation)) return s;
  return { ...s, rows: { ...s.rows, [month]: { ...rowsOf(s, month), loading: true, failed: null } } };
}

/** A page arrived. It replaces what the month held from its offset on; a short
 *  page (or none) is the month's last. */
export function pageLoaded<T>(
  s: HistoryState<T>,
  key: string,
  generation: number,
  month: string,
  offset: number,
  page: T[],
  pageSize: number,
): HistoryState<T> {
  if (!mine(s, key, generation)) return s;
  const r = rowsOf(s, month);
  const items = [...r.items.slice(0, offset), ...page];
  return { ...s, rows: { ...s.rows, [month]: { items, loading: false, failed: null, complete: page.length < pageSize } } };
}

export function pageFailed<T>(s: HistoryState<T>, key: string, generation: number, month: string, error: Error): HistoryState<T> {
  if (!mine(s, key, generation)) return s;
  return { ...s, rows: { ...s.rows, [month]: { ...rowsOf(s, month), loading: false, failed: error } } };
}

/** "try again" for one month: only its failure is cleared; the other months
 *  and the entries it already holds stay. */
export function retryMonth<T>(s: HistoryState<T>, month: string): HistoryState<T> {
  const r = s.rows[month];
  if (!r?.failed) return s;
  return { ...s, rows: { ...s.rows, [month]: { ...r, failed: null } } };
}

/** The entries held for a month. */
export const monthItems = <T>(s: HistoryState<T>, month: string): T[] => rowsOf(s, month).items;

// ─── the page of its own ─────────────────────────────────────────────────────

/** The page's address, as the avatar's menu opens it. */
export const HISTORY_PATH = '/me/history';

export function isHistoryPath(path: string): boolean {
  return path === HISTORY_PATH || path === `${HISTORY_PATH}/`;
}
