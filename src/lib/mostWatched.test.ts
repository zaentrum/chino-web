import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offeredFilter } from './mostWatched.ts';
import { featuresFrom } from './runtimeConfig.ts';

test('5.C23: a kept most watched sort on a server without it is the order by title', () => {
  for (const sort of ['watched_by_me', 'watched_here']) {
    assert.deepEqual(offeredFilter({ sort, genre: 'Drama' }, false), { sort: undefined, genre: 'Drama' });
    assert.deepEqual(offeredFilter({ sort }, true), { sort });
  }
  assert.deepEqual(offeredFilter({ sort: 'year' }, false), { sort: 'year' });
});

test('5.C23: only an explicit true offers the sorts', () => {
  assert.equal(featuresFrom({ features: { most_watched: true } }).mostWatched, true);
  for (const raw of [{}, { features: { most_watched: 'true' } }]) assert.equal(featuresFrom(raw).mostWatched, false);
});
