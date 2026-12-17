// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// The watch history on a page of its own (docs/chino, 16.5.1, change 16.C29).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HISTORY_KINDS,
  HISTORY_PAGE,
  HISTORY_PATH,
  HISTORY_WORDS,
  countHeading,
  currentMonth,
  dayOfMonth,
  defaultExpansion,
  expansionFor,
  emptyState,
  freshHistory,
  historyKey,
  isHistoryPath,
  monthHeading,
  monthItemsPath,
  monthItems,
  monthsFailed,
  monthsLoaded,
  monthsPath,
  nextOffset,
  pageFailed,
  pageLoaded,
  pageRequested,
  retryMonth,
  toggleMonth,
  toggleYear,
  visibleMonths,
  yearGroups,
  type Expansion,
  type HistoryKind,
  type HistoryState,
  type MonthCount,
} from './historyMonths.ts';

type Row = { id: string; kind: 'movie' | 'episode'; watched_at: string };

// A fake chino-api answering the two reads as the contract says: months newest
// first with zero months left out, one entry for each viewing, newest first,
// the month and the day those of the zone given (the stamps here are written
// in that zone's offset already).
function server(rows: Row[]) {
  const matches = (r: Row, kind: HistoryKind) =>
    kind === 'all' || (kind === 'movies' ? r.kind === 'movie' : r.kind === 'episode');
  const asked: string[] = [];
  return {
    asked,
    months(kind: HistoryKind, zone: string): MonthCount[] {
      asked.push(monthsPath(kind, zone));
      const counts = new Map<string, number>();
      for (const r of rows.filter((x) => matches(x, kind))) {
        const m = r.watched_at.slice(0, 7);
        counts.set(m, (counts.get(m) ?? 0) + 1);
      }
      return [...counts].map(([month, count]) => ({ month, count })).sort((a, b) => (a.month < b.month ? 1 : -1));
    },
    items(kind: HistoryKind, zone: string, month: string, limit: number, offset: number): Row[] {
      asked.push(monthItemsPath(kind, zone, month, limit, offset));
      return rows
        .filter((r) => matches(r, kind) && r.watched_at.slice(0, 7) === month)
        .sort((a, b) => (a.watched_at < b.watched_at ? 1 : -1))
        .slice(offset, offset + limit);
    },
  };
}

const ZONE = 'Europe/Example';
const KEY = historyKey('all', ZONE);

/** A month's rows for the fake server: `n` viewings on made-up ids. */
function month(m: string, n: number, kind: Row['kind'] = 'movie'): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${m}-${i}`,
    kind,
    watched_at: `${m}-${String((i % 28) + 1).padStart(2, '0')}T20:00:00+01:00`,
  }));
}

/** What a page would ask for now, for the months in view: the months with an
 *  offset to fetch, as the hook decides it. */
function wanted<T>(s: HistoryState<T>, open: string[]): { month: string; offset: number }[] {
  const out: { month: string; offset: number }[] = [];
  for (const month of open) {
    const offset = nextOffset(s, month);
    if (offset !== null) out.push({ month, offset });
  }
  return out;
}

// ─── the words ───────────────────────────────────────────────────────────────

test('16.C29: the page says watch history, the choice all, movies, shows, and the states in the words of 16.9', () => {
  assert.deepEqual(HISTORY_KINDS, [
    { value: 'all', label: 'all' },
    { value: 'movies', label: 'movies' },
    { value: 'shows', label: 'shows' },
  ]);
  assert.equal(HISTORY_WORDS.title, 'watch history');
  assert.equal(HISTORY_WORDS.noMatch, 'nothing matches this choice');
  assert.equal(HISTORY_WORDS.monthFailed, "couldn't load this month");
  assert.equal(HISTORY_WORDS.empty, 'nothing watched yet');
  assert.equal(HISTORY_WORDS.emptyHint, 'A movie or an episode shows here once you finish it, or mark it as watched.');
  assert.equal(HISTORY_WORDS.failed, "couldn't load your watch history");
});

test('16.C29: a heading says its count in brackets: "2026 (142)", "November 2026 (12)"', () => {
  assert.equal(countHeading('2026', 142), '2026 (142)');
  assert.equal(countHeading(monthHeading('2026-11'), 12), 'November 2026 (12)');
  assert.equal(monthHeading('2027-01'), 'January 2027');
});

test('16.C29: the page has an address of its own', () => {
  assert.equal(HISTORY_PATH, '/me/history');
  assert.equal(isHistoryPath('/me/history'), true);
  assert.equal(isHistoryPath('/me/history/'), true);
  assert.equal(isHistoryPath('/me'), false);
});

// ─── the zone is sent, the day comes from it ─────────────────────────────────

test('16.C29: both requests send the viewer\'s zone, and the choice', () => {
  assert.equal(monthsPath('shows', 'Europe/Example'), '/api/v1/me/viewings/months?kind=shows&tz=Europe%2FExample');
  assert.equal(
    monthItemsPath('movies', 'Europe/Example', '2026-11', HISTORY_PAGE, 200),
    `/api/v1/me/viewings?month=2026-11&kind=movies&tz=Europe%2FExample&limit=${HISTORY_PAGE}&offset=200`,
  );
  assert.ok(HISTORY_PAGE >= 1 && HISTORY_PAGE <= 200);
});

test('16.C29: the day is the date in the stamp\'s own offset, never the UTC one', () => {
  // 23:30 on the 5th at -05:00 is the 6th in UTC; 00:10 on the 6th at +13:00 is the 5th in UTC.
  assert.equal(dayOfMonth('2026-11-05T23:30:00-05:00'), 5);
  assert.equal(dayOfMonth('2026-11-06T00:10:00+13:00'), 6);
  assert.equal(dayOfMonth('2026-11-30T08:00:00Z'), 30);
  assert.equal(dayOfMonth('2026-11-01T00:00:00.250+01:00'), 1);
  assert.equal(dayOfMonth(null), null);
  assert.equal(dayOfMonth('not a time'), null);
  assert.equal(dayOfMonth('2026-11-00T08:00:00Z'), null);
});

test('16.C29: the current month is the viewer\'s zone\'s, not UTC\'s', () => {
  const now = new Date('2026-12-31T23:30:00Z');
  assert.equal(currentMonth(now, 'UTC'), '2026-12');
  assert.equal(currentMonth(now, 'Pacific/Auckland'), '2027-01');
  assert.equal(currentMonth(now, 'Pacific/Pago_Pago'), '2026-12');
});

// ─── years, totals, the choice ───────────────────────────────────────────────

test('16.C29: a year\'s total is the sum of its months, years and months newest first', () => {
  const api = server([...month('2026-11', 12), ...month('2026-03', 75), ...month('2025-12', 3), ...month('2025-01', 1)]);
  const groups = yearGroups(api.months('all', ZONE));
  assert.deepEqual(
    groups.map((g) => [g.year, g.count, g.months.map((m) => m.month)]),
    [
      ['2026', 87, ['2026-11', '2026-03']],
      ['2025', 4, ['2025-12', '2025-01']],
    ],
  );
  assert.deepEqual(groups.map((g) => countHeading(g.year, g.count)), ['2026 (87)', '2025 (4)']);
});

test('16.C29: a title watched again counts in each month it was watched; the counts follow the choice', () => {
  const rows: Row[] = [
    { id: 'a', kind: 'movie', watched_at: '2026-11-11T20:00:00+01:00' },
    { id: 'a', kind: 'movie', watched_at: '2026-11-12T20:00:00+01:00' },
    { id: 'a', kind: 'movie', watched_at: '2026-12-03T20:00:00+01:00' },
    { id: 'e', kind: 'episode', watched_at: '2026-12-04T20:00:00+01:00' },
  ];
  const api = server(rows);
  assert.deepEqual(api.months('all', ZONE), [{ month: '2026-12', count: 2 }, { month: '2026-11', count: 2 }]);
  assert.deepEqual(api.months('movies', ZONE), [{ month: '2026-12', count: 1 }, { month: '2026-11', count: 2 }]);
  assert.deepEqual(api.months('shows', ZONE), [{ month: '2026-12', count: 1 }]);
  assert.equal(yearGroups(api.months('movies', ZONE))[0].count, 3);
  assert.equal(yearGroups(api.months('shows', ZONE))[0].count, 1);
});

// ─── what it opens with, expanding and collapsing ────────────────────────────

const MONTHS: MonthCount[] = [
  { month: '2026-12', count: 4 },
  { month: '2026-11', count: 12 },
  { month: '2025-06', count: 2 },
];

test('16.C29: it opens with the current year and its current month expanded, the rest collapsed', () => {
  const e = defaultExpansion(MONTHS, '2026-11');
  assert.deepEqual(e, { years: { 2026: true }, months: { '2026-11': true } });
  assert.deepEqual(visibleMonths(MONTHS, e), ['2026-11']);
});

test('16.C29: nothing in the current month: it opens with the newest year and its newest month', () => {
  const e = defaultExpansion(MONTHS.slice(1), '2027-02');
  assert.deepEqual(e, { years: { 2026: true }, months: { '2026-11': true } });
  // The current month is not the newest and has nothing: still the newest.
  assert.deepEqual(defaultExpansion(MONTHS, '2026-10'), { years: { 2026: true }, months: { '2026-12': true } });
  assert.deepEqual(defaultExpansion([], '2026-12'), { years: {}, months: {} });
});

test('16.C29: a heading expands and collapses its year or month; a month in a collapsed year is not in view', () => {
  let e: Expansion = defaultExpansion(MONTHS, '2026-11');
  e = toggleMonth(e, '2026-12');
  assert.deepEqual(visibleMonths(MONTHS, e), ['2026-12', '2026-11']);
  e = toggleYear(e, '2026');
  assert.deepEqual(visibleMonths(MONTHS, e), []);
  // Open again, the months keep what they had.
  e = toggleYear(e, '2026');
  assert.deepEqual(visibleMonths(MONTHS, e), ['2026-12', '2026-11']);
  e = toggleMonth(e, '2026-11');
  assert.deepEqual(visibleMonths(MONTHS, e), ['2026-12']);
  e = toggleYear(e, '2025');
  e = toggleMonth(e, '2025-06');
  assert.deepEqual(visibleMonths(MONTHS, e), ['2026-12', '2025-06']);
});

// ─── entries load in pages, only for what is expanded ────────────────────────

test('16.C29: only an expanded month asks for its entries; the others ask for none until they are expanded', () => {
  const s = monthsLoaded(freshHistory<Row>(KEY, 1), KEY, 1, MONTHS);
  const e = defaultExpansion(MONTHS, '2026-11');
  assert.deepEqual(wanted(s, visibleMonths(MONTHS, e)), [{ month: '2026-11', offset: 0 }]);
  // Nothing before the months are known.
  assert.deepEqual(wanted(freshHistory<Row>(KEY, 1), ['2026-11']), []);
  // Expanded: it asks, once.
  const opened = visibleMonths(MONTHS, toggleMonth(e, '2026-12'));
  assert.deepEqual(wanted(s, opened), [{ month: '2026-12', offset: 0 }, { month: '2026-11', offset: 0 }]);
  const asking = pageRequested(s, KEY, 1, '2026-12');
  assert.deepEqual(wanted(asking, opened), [{ month: '2026-11', offset: 0 }]);
});

test('16.C29: a month of 250 entries loads in pages and all 250 show; a month closed again keeps its entries', () => {
  const api = server(month('2026-11', 250));
  const months = api.months('all', ZONE);
  let s = monthsLoaded(freshHistory<Row>(KEY, 1), KEY, 1, months);
  const requests: number[] = [];
  for (let step = 0; step < 10; step++) {
    const next = nextOffset(s, '2026-11');
    if (next === null) break;
    requests.push(next);
    s = pageRequested(s, KEY, 1, '2026-11');
    s = pageLoaded(s, KEY, 1, '2026-11', next, api.items('all', ZONE, '2026-11', HISTORY_PAGE, next), HISTORY_PAGE);
  }
  assert.deepEqual(requests, [0, HISTORY_PAGE, 2 * HISTORY_PAGE]);
  assert.equal(monthItems(s, '2026-11').length, 250);
  assert.equal(nextOffset(s, '2026-11'), null);
  assert.equal(new Set(monthItems(s, '2026-11').map((r) => r.id)).size, 250);
});

test('16.C29: a month that ends short of its count stops asking', () => {
  let s = monthsLoaded(freshHistory<Row>(KEY, 1), KEY, 1, [{ month: '2026-11', count: 5 }]);
  s = pageLoaded(s, KEY, 1, '2026-11', 0, month('2026-11', 3), HISTORY_PAGE);
  assert.equal(nextOffset(s, '2026-11'), null);
});

// ─── the two states ──────────────────────────────────────────────────────────

test('16.C29: a choice that matches nothing says so, and nothing watched yet is only for the choice all', () => {
  assert.equal(emptyState('movies', []), 'no-match');
  assert.equal(emptyState('shows', []), 'no-match');
  assert.equal(emptyState('all', []), 'nothing-watched');
  assert.equal(emptyState('all', MONTHS), null);
  assert.equal(emptyState('shows', MONTHS), null);
});

test('16.C29: a month that couldn\'t load keeps the months shown; try again clears that month only', () => {
  let s = monthsLoaded(freshHistory<Row>(KEY, 1), KEY, 1, MONTHS);
  s = pageLoaded(s, KEY, 1, '2026-12', 0, month('2026-12', 4), HISTORY_PAGE);
  s = pageRequested(s, KEY, 1, '2026-11');
  s = pageFailed(s, KEY, 1, '2026-11', new Error('boom'));
  s = pageRequested(s, KEY, 1, '2025-06');
  s = pageFailed(s, KEY, 1, '2025-06', new Error('boom'));
  // The months and the entries already in stay; the failed months ask for nothing more by themselves.
  assert.deepEqual(s.months, MONTHS);
  assert.equal(monthItems(s, '2026-12').length, 4);
  assert.equal(s.rows['2026-11'].failed?.message, 'boom');
  assert.equal(nextOffset(s, '2026-11'), null);
  // Try again for 2026-11: only it asks again.
  const again = retryMonth(s, '2026-11');
  assert.equal(again.rows['2026-11'].failed, null);
  assert.equal(nextOffset(again, '2026-11'), 0);
  assert.equal(again.rows['2025-06'].failed?.message, 'boom');
  assert.equal(nextOffset(again, '2025-06'), null);
  assert.equal(again.months, s.months);
  // A month that failed on its second page keeps its first page and goes on from there.
  let p = monthsLoaded(freshHistory<Row>(KEY, 1), KEY, 1, [{ month: '2026-11', count: 250 }]);
  p = pageLoaded(p, KEY, 1, '2026-11', 0, month('2026-11', HISTORY_PAGE), HISTORY_PAGE);
  p = pageFailed(retryMonth(pageRequested(p, KEY, 1, '2026-11'), '2026-11'), KEY, 1, '2026-11', new Error('boom'));
  assert.equal(monthItems(p, '2026-11').length, HISTORY_PAGE);
  assert.equal(nextOffset(retryMonth(p, '2026-11'), '2026-11'), HISTORY_PAGE);
});

test('16.C29: the months that couldn\'t load are kept as a failure of the page, cleared by a fresh start', () => {
  const failed = monthsFailed(freshHistory<Row>(KEY, 1), KEY, 1, new Error('down'));
  assert.equal(failed.months, null);
  assert.equal(failed.error?.message, 'down');
  assert.equal(freshHistory<Row>(KEY, 2).error, null);
});

test('16.C29: an answer asked for under another choice, zone or start is dropped', () => {
  const s = monthsLoaded(freshHistory<Row>(KEY, 2), KEY, 2, MONTHS);
  const other = historyKey('movies', ZONE);
  assert.equal(monthsLoaded(s, other, 2, []), s);
  assert.equal(monthsLoaded(s, KEY, 1, []), s);
  assert.equal(pageLoaded(s, KEY, 1, '2026-11', 0, month('2026-11', 2), HISTORY_PAGE), s);
  assert.equal(pageFailed(s, other, 2, '2026-11', new Error('x')), s);
  assert.equal(pageRequested(s, KEY, 1, '2026-11'), s);
  assert.equal(monthsFailed(s, KEY, 1, new Error('x')), s);
  assert.notEqual(historyKey('all', 'Zone/A'), historyKey('all', 'Zone/B'));
});

test('16.C29: a change of choice resets the expansion: no month the new default collapses is asked for', () => {
  const before: MonthCount[] = [{ month: '2026-12', count: 4 }, { month: '2026-11', count: 12 }];
  // The person expanded 2026-12 as well, under the choice all.
  const stored = { for: before, expansion: toggleMonth(defaultExpansion(before, '2026-11'), '2026-12') };
  assert.deepEqual(expansionFor(before, stored, '2026-11').open, ['2026-12', '2026-11']);
  // Movies: other months, a new array; the stored expansion is not for it.
  const after: MonthCount[] = [{ month: '2026-12', count: 1 }, { month: '2026-11', count: 2 }];
  assert.deepEqual(expansionFor(after, stored, '2026-11').open, ['2026-11']);
  assert.deepEqual(expansionFor(after, null, '2026-11').open, ['2026-11']);
  assert.deepEqual(expansionFor(before, null, '2026-11').open, ['2026-11']);
});
