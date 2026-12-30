// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPersonsPause, type HeardPause } from './outsidePause.ts';

/** A media key's pause of a title that plays. */
const key: HeardPause = { wanted: true, paused: true, sourceUp: true, browsers: false, ended: false, failed: false, startPending: false, aheadSec: 30 };

test("a pause from outside the page with enough buffered ahead is the person's", () => {
  assert.equal(isPersonsPause(key), true);
  assert.equal(isPersonsPause({ ...key, aheadSec: 0.5 }), true);
});

test('with nothing buffered ahead the stream has stopped', () => {
  assert.equal(isPersonsPause({ ...key, aheadSec: 0 }), false);
  assert.equal(isPersonsPause({ ...key, aheadSec: 0.4 }), false);
});

for (const [name, other] of [
  ['one the player paused itself, the wish gone already', { wanted: false }],
  ['one the player has played on since', { paused: false }],
  ['a source that is not up', { sourceUp: false }],
  ["the browser's own, as the page goes", { browsers: true }],
  ['a title that has ended', { ended: true }],
  ['one that has failed', { failed: true }],
  ['one the browser never started', { startPending: true }],
] as const) {
  test(`not the person's: ${name}`, () => {
    assert.equal(isPersonsPause({ ...key, ...other }), false);
  });
}
