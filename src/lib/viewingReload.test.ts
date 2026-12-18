// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// What the history does after a viewing is changed or deleted (docs/chino, 16.C31):
// it is read again softly, and a row shows actions only for a viewing with an id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HISTORY_PAGE,
  defaultExpansion,
  expansionFor,
  freshHistory,
  isMonthOpen,
  monthItems,
  monthsLoaded,
  monthsToRefresh,
  pageLoaded,
  refreshOffsets,
  softLoaded,
  toggleMonth,
  type HistoryState,
  type MonthCount,
} from './historyMonths.ts';
import { actionsShown } from './viewingChange.ts';
import { MARK_DAY_WORDS, confirmLabel } from './markDay.ts';

type Row = { id: string };
const KEY = 'all|Z';
const rows = (m: string, n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: `${m}-${i}` }));

/** A page that has loaded 2026-12 (3) and 2026-11 (2), both open. */
function loaded(): { s: HistoryState<Row>; months: MonthCount[] } {
  const months = [{ month: '2026-12', count: 3 }, { month: '2026-11', count: 2 }];
  let s = monthsLoaded(freshHistory<Row>(KEY, 1), KEY, 1, months);
  s = pageLoaded(s, KEY, 1, '2026-12', 0, rows('2026-12', 3), HISTORY_PAGE);
  s = pageLoaded(s, KEY, 1, '2026-11', 0, rows('2026-11', 2), HISTORY_PAGE);
  return { s, months };
}

test('16C31: a soft reload keeps what the person expanded, though the months are a new list', () => {
  const { s, months } = loaded();
  const stored = { for: s.base!, expansion: toggleMonth(defaultExpansion(months, '2026-12'), '2026-11') };
  const next = [{ month: '2026-12', count: 2 }, { month: '2026-11', count: 2 }];
  const after = softLoaded(s, KEY, 1, next, { '2026-12': rows('2026-12', 2), '2026-11': rows('2026-11', 2) });
  assert.notEqual(after.months, s.months);
  const { expansion } = expansionFor(after.months!, stored, '2026-12', after.base);
  assert.equal(isMonthOpen(expansion, '2026-11'), isMonthOpen(stored.expansion, '2026-11'));
  assert.deepEqual(expansion, stored.expansion);
  // Not kept across a real new start.
  assert.notDeepEqual(expansionFor(next, stored, '2026-12').expansion, stored.expansion);
});

test('16C31: a soft reload never drops to the skeleton: months and rows are there throughout', () => {
  const { s } = loaded();
  const after = softLoaded(s, KEY, 1, [{ month: '2026-12', count: 3 }, { month: '2026-11', count: 2 }], {
    '2026-12': rows('2026-12', 3),
    '2026-11': rows('2026-11', 2),
  });
  assert.notEqual(after.months, null);
  assert.equal(after.error, null);
  assert.equal(monthItems(after, '2026-12').length, 3);
  assert.equal(after.rows['2026-12'].loading, false);
});

test('16C31: the open months that hold entries are read again, page by page as far as they were loaded', () => {
  const { s } = loaded();
  assert.deepEqual(monthsToRefresh(s, ['2026-12', '2026-11', '2026-10']), ['2026-12', '2026-11']);
  assert.deepEqual(monthsToRefresh(s, ['2026-10']), []);
  assert.deepEqual(refreshOffsets(0, 100), [0]);
  assert.deepEqual(refreshOffsets(250, 100), [0, 100, 200]);
});

test('16C31: a month emptied by a delete leaves, and the counts follow', () => {
  const { s } = loaded();
  const after = softLoaded(s, KEY, 1, [{ month: '2026-12', count: 2 }], { '2026-12': rows('2026-12', 2) });
  assert.deepEqual(after.months, [{ month: '2026-12', count: 2 }]);
  assert.equal(after.rows['2026-11'], undefined);
  assert.equal(monthItems(after, '2026-12').length, 2);
});

test('16C31: an answer of an older start is dropped', () => {
  const { s } = loaded();
  assert.equal(softLoaded(s, KEY, 0, [], {}), s);
  assert.equal(softLoaded(s, 'other|Z', 1, [], {}), s);
});

test('16C31: a row without viewing_id shows no actions', () => {
  assert.equal(actionsShown(undefined), false);
  assert.equal(actionsShown(0), true);
  assert.equal(actionsShown(12), true);
});

test('16C31: the first-mark dialog keeps "mark as watched"; a change of day says "change day"', () => {
  assert.equal(confirmLabel(), 'mark as watched');
  assert.equal(confirmLabel(), MARK_DAY_WORDS.mark);
  assert.equal(confirmLabel('change day'), 'change day');
});
