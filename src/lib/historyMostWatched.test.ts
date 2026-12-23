import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastWatched, mostWatchedPath, timesWatched } from './historyMostWatched.ts';
import { featuresFrom } from './runtimeConfig.ts';

test('16.C32: only an explicit true offers most watched', () => {
  assert.equal(featuresFrom({ features: { history_most_watched: true } }).historyMostWatched, true);
  for (const raw of [{}, { features: { most_watched: true } }, { features: { history_most_watched: 'true' } }]) {
    assert.equal(featuresFrom(raw).historyMostWatched, false);
  }
});

test('16.C32: the number, the last day and the request', () => {
  assert.equal(timesWatched('movie', 1), '1 time');
  assert.equal(timesWatched('movie', 3), '3 times');
  assert.equal(timesWatched('series', 1), '1.0 times');
  assert.equal(lastWatched('2026-11-05T00:30:00+01:00'), 'last 5 nov 2026');
  assert.equal(
    mostWatchedPath('last_year', 'shows', 'Etc/GMT+1', 60, 60),
    '/api/v1/me/viewings/most-watched?period=last_year&kind=shows&tz=Etc%2FGMT%2B1&limit=60&offset=60',
  );
});
