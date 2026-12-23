// What a title's page says of its viewings (change 6.C27): run with
// `node --test src/lib/viewings.test.ts`.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayWords, viewingsPath, watchedThrough, watchedTimes } from './viewings.ts';

test('6.C27: a movie or an episode says how many times it was watched', () => {
  assert.equal(watchedTimes(1), 'watched once');
  assert.equal(watchedTimes(2), 'watched 2 times');
  assert.equal(watchedTimes(3), 'watched 3 times');
});

test('6.C27: a show says how many times it was watched through', () => {
  assert.equal(watchedThrough(1), 'watched through once');
  assert.equal(watchedThrough(2), 'watched through 2 times');
});

test('6.C27: a day is written as "5 nov 2026", in every month', () => {
  assert.equal(dayWords('2026-11-05'), '5 nov 2026');
  assert.deepEqual(
    Array.from({ length: 12 }, (_, i) => dayWords(`2026-${String(i + 1).padStart(2, '0')}-10`).split(' ')[1]),
    ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'],
  );
  assert.equal(dayWords('2025-12-31'), '31 dec 2025');
});

test('6.C27: the request names the title and the viewer’s time zone', () => {
  assert.equal(viewingsPath('a b', 'Europe/Zurich'), '/api/v1/me/items/a%20b/viewings?tz=Europe%2FZurich');
});
