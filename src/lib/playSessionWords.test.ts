// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// The words of spec/chino/errors.md, When an account's limits refuse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CANCEL,
  PLAYING_ELSEWHERE,
  STOP_STREAM,
  STREAM_STOPPED,
  couldntStop,
  elsewhereSentence,
  sinceWords,
  stoppedSentence,
} from './playSessionWords.ts';

test('a stopped stream says who stopped it', () => {
  assert.equal(STREAM_STOPPED, 'this stream was stopped');
  assert.equal(stoppedSentence({ by: 'admin', name: 'Alex Urban', here: false }), 'Alex Urban, an admin of this server, stopped it.');
  assert.equal(stoppedSentence({ by: 'admin', here: false }), 'An admin of this server stopped it.');
  assert.equal(stoppedSentence({ by: 'self', here: false }), 'It was stopped from another device of this account.');
  // Another tab of this browser: no other device, and no sentence that says one.
  assert.equal(stoppedSentence({ by: 'self', here: true }), '');
});

test('the dialog: its title, its sentence by the number of devices, and its buttons', () => {
  assert.equal(PLAYING_ELSEWHERE, 'playing elsewhere');
  assert.equal(STOP_STREAM, 'stop');
  assert.equal(CANCEL, 'cancel');
  assert.equal(elsewhereSentence(1), 'This account plays on 1 device at a time, and it is playing.');
  assert.equal(elsewhereSentence(2), 'This account plays on 2 devices at once, and both are playing.');
  assert.equal(elsewhereSentence(3), 'This account plays on 3 devices at once, and all 3 are playing.');
});

test('since when a stream plays or has been paused, by this device\'s clock', () => {
  const at = new Date(2026, 11, 22, 8, 5).toISOString();
  assert.equal(sinceWords(at, 'playing'), 'since 08:05');
  assert.equal(sinceWords(at, 'paused'), 'paused since 08:05');
  assert.equal(sinceWords('', 'playing'), '');
  assert.equal(sinceWords('not a time', 'paused'), '');
  assert.equal(sinceWords(undefined, undefined), '');
});

test('a stream that could not be stopped: the action, then the cause', () => {
  assert.equal(couldntStop(500), "Couldn't stop that stream. The server ran into a problem.");
  assert.equal(couldntStop(null), "Couldn't stop that stream. Can't reach the server.");
});
