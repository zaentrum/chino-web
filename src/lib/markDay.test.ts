// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// Marking as watched asks for a day (docs/chino, 16.C30).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARK_AGAIN_NAME, MARK_DAY_WORDS, askClosed, dayOf, isFuture, markAgainShown, markRequest, postMark, validDay, watchedPress } from './markDay.ts';

type Sent = { url: string; init: { method: string; headers: Record<string, string>; body?: string } };

function server(status: number, body: unknown) {
  const sent: Sent[] = [];
  const send = async (url: string, init: Sent['init']) => {
    sent.push({ url, init });
    return { status, json: async () => body };
  };
  return { sent, send };
}

test('16C30: Today is sent as it always was, with no day and no zone', async () => {
  const s = server(204, null);
  assert.equal(await postMark(s.send, 't', 'item 1', null, 'Europe/Zurich'), 'marked');
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].url, '/api/v1/me/items/item%201/watched');
  assert.equal(s.sent[0].init.method, 'POST');
  assert.equal(s.sent[0].init.body, undefined);
});

test('16C30: a chosen day is sent as watched_on with the viewer\'s zone', async () => {
  const s = server(204, null);
  assert.equal(await postMark(s.send, 't', 'a', '2026-12-01', 'America/New_York'), 'marked');
  assert.equal(s.sent[0].url, '/api/v1/me/items/a/watched?tz=America%2FNew_York');
  assert.deepEqual(JSON.parse(s.sent[0].init.body ?? ''), { watched_on: '2026-12-01' });
  assert.equal(s.sent[0].init.headers['Content-Type'], 'application/json');
  assert.equal(s.sent[0].init.headers.Authorization, 'Bearer t');
});

test('16C30: a day the server refuses as later than today is reported as that, any other refusal as failed', async () => {
  assert.equal(await postMark(server(400, { error: 'watched_on_in_future' }).send, 't', 'a', '2999-01-01', 'UTC'), 'future');
  assert.equal(await postMark(server(400, { error: 'watched_on_invalid' }).send, 't', 'a', 'x', 'UTC'), 'failed');
  assert.equal(await postMark(server(204, null).send, 't', 'a', '2026-01-01', 'UTC'), 'marked');
  const down = async () => {
    throw new Error('offline');
  };
  assert.equal(await postMark(down, 't', 'a', '2026-01-01', 'UTC'), 'failed');
});

test('16C30: the latest pickable day is today in the viewer\'s zone, not UTC', () => {
  const moment = new Date('2026-12-17T23:30:00Z');
  assert.equal(dayOf(moment, 'UTC'), '2026-12-17');
  assert.equal(dayOf(moment, 'Europe/Zurich'), '2026-12-18');
  assert.equal(dayOf(moment, 'America/Los_Angeles'), '2026-12-17');
  assert.equal(isFuture('2026-12-18', '2026-12-17'), true);
  assert.equal(isFuture('2026-12-17', '2026-12-17'), false);
  assert.equal(isFuture('2026-01-01', '2026-12-17'), false);
});

test('16C30: only a whole day counts as chosen', () => {
  assert.equal(validDay('2026-12-17'), '2026-12-17');
  assert.equal(validDay(''), null);
  assert.equal(validDay('2026-13-40'), null);
  assert.equal(markRequest('a', null, 'UTC').body, undefined);
});

// 16.C30, mark again: a title already marked offers it beside the watched control.

test('16C30: mark again is offered only for a title that is already marked', () => {
  assert.equal(markAgainShown(true), true);
  assert.equal(markAgainShown(false), false);
  assert.equal(MARK_AGAIN_NAME, 'mark again');
});

test('16C30: mark again opens the same question as a first mark, and the watched control still only takes the mark off', () => {
  assert.equal(watchedPress(false), 'ask');
  assert.equal(watchedPress(true), 'unmark');
  assert.equal(MARK_DAY_WORDS.question, 'When did you watch it?');
  assert.equal(MARK_DAY_WORDS.mark, 'mark as watched');
});

test('16C30: mark again sends the same call as a mark, and the mark stays on', async () => {
  const first = server(204, null);
  const again = server(204, null);
  await postMark(first.send, 't', 'a', '2026-12-01', 'UTC');
  await postMark(again.send, 't', 'a', '2026-12-01', 'UTC');
  assert.deepEqual(again.sent, first.sent);
});

test('16C30: cancelling mark again sends nothing and leaves the mark as it was', () => {
  const s = server(204, null);
  const closed = askClosed(true);
  assert.equal(closed.sent, false);
  assert.equal(closed.watched, true);
  assert.equal(s.sent.length, 0);
});
