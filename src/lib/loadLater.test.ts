// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLater } from './loadLater.ts';

test('a part that cannot be fetched throws nothing, and is asked again at the next call', async () => {
  let calls = 0;
  let there = false;
  const later = loadLater(async () => {
    calls++;
    if (!there) throw new TypeError('Failed to fetch dynamically imported module');
    return { default: 'the list' };
  });
  assert.equal(await later.load(), false);
  assert.equal(later.get(), null);
  assert.equal(calls, 1);
  there = true;
  // Two calls while it is on its way are one fetch.
  assert.deepEqual(await Promise.all([later.load(), later.load()]), [true, true]);
  assert.equal(later.get(), 'the list');
  assert.equal(calls, 2);
  assert.equal(await later.load(), true);
  assert.equal(calls, 2);
});
