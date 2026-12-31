// Wrong movie, wrong show, wrong episode (change 6.C31): the words, what a
// press sends and reads back, and what the page shows of a title.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { featuresFrom } from './runtimeConfig.ts';
import {
  WRONG_WAITS_MS,
  WRONG_WORDS,
  forgetWrong,
  moreFor,
  pressWrong,
  readWrong,
  sendWrong,
  subscribeWrong,
  wrongClock,
  wrongItemText,
  wrongKind,
  wrongPress,
  wrongRead,
  wrongShown,
  type WrongPress,
  type WrongState,
} from './wrongTitle.ts';

test('6.C31: the words, in the specification’s spelling', () => {
  assert.deepEqual(WRONG_WORDS, {
    movie: 'wrong movie',
    series: 'wrong show',
    episode: 'wrong episode',
    reported: 'reported',
    corrected: 'corrected',
    checked: 'checked',
    notSent: 'not sent',
  });
  assert.equal(moreFor('Quibbleton Teapots'), 'more for Quibbleton Teapots');
  assert.equal(moreFor('S01E03'), 'more for S01E03');
});

test('6.C31: the item says the kind, then the state, then that a press was not sent', () => {
  assert.equal(wrongItemText('movie', null, false), 'wrong movie');
  assert.equal(wrongItemText('series', 'reported', false), 'wrong show · reported');
  assert.equal(wrongItemText('episode', 'corrected', false), 'wrong episode · corrected');
  assert.equal(wrongItemText('movie', 'checked', false), 'wrong movie · checked');
  assert.equal(wrongItemText('movie', null, true), 'wrong movie · not sent');
  assert.equal(wrongItemText('movie', 'reported', true), 'wrong movie · reported · not sent');
});

test('6.C31: a movie, a show and an episode have the item, nothing else', () => {
  assert.deepEqual(['movie', 'series', 'episode', 'season', 'music', undefined].map(wrongKind), ['movie', 'series', 'episode', null, null, null]);
});

test('6.C31: a press on a reported title takes the word back; any other reports', () => {
  assert.equal(wrongPress(null), 'PUT');
  assert.equal(wrongPress('reported'), 'DELETE');
  assert.equal(wrongPress('corrected'), 'PUT');
  assert.equal(wrongPress('checked'), 'PUT');
});

test('6.C31: `wrong` as the server says it; left out or unknown says nothing', () => {
  for (const state of [null, 'reported', 'corrected', 'checked'] as const) assert.equal(readWrong(state), state);
  for (const raw of [undefined, '', 'refused', 1, true]) assert.equal(readWrong(raw), undefined);
});

test('6.C31: offered only where /api/config says features.wrongTitle is true', () => {
  assert.equal(featuresFrom({ features: { wrongTitle: true } }).wrongTitle, true);
  for (const raw of [{}, { features: {} }, { features: { wrongTitle: false } }, { features: { wrongTitle: 'true' } }, { features: { wrong_title: true } }, null]) {
    assert.equal(featuresFrom(raw).wrongTitle, false, JSON.stringify(raw));
  }
});

const answering = (status: number, body: unknown, asked: [string, RequestInit][] = []) =>
  (async (url: string, init: RequestInit) => {
    asked.push([url, init]);
    return { status, json: async () => body };
  }) as unknown as typeof fetch;

test('6.C31: the request, and the state its 200 answers', async () => {
  const asked: [string, RequestInit][] = [];
  assert.equal(await sendWrong(answering(200, { state: 'reported' }, asked), 'tok', 'a/b', 'PUT'), 'reported');
  assert.equal(await sendWrong(answering(200, { state: null }, asked), 'tok', 'm1', 'DELETE'), null);
  assert.deepEqual(
    asked.map(([url, init]) => [init.method, url, (init.headers as Record<string, string>).Authorization, init.body]),
    [
      ['PUT', '/api/v1/items/a%2Fb/wrong', 'Bearer tok', undefined],
      ['DELETE', '/api/v1/items/m1/wrong', 'Bearer tok', undefined],
    ],
  );
});

test('6.C31: every other answer is not sent', async () => {
  for (const status of [201, 204, 401, 403, 404, 429, 500, 502, 503]) {
    assert.equal(await sendWrong(answering(status, { state: 'reported' }), 't', 'm1', 'PUT'), undefined, String(status));
  }
  for (const body of [null, {}, { state: 'other' }]) {
    assert.equal(await sendWrong(answering(200, body), 't', 'm1', 'PUT'), undefined, JSON.stringify(body));
  }
  const unreadable = (async () => ({ status: 200, json: () => Promise.reject(new SyntaxError('no JSON')) })) as unknown as typeof fetch;
  assert.equal(await sendWrong(unreadable, 't', 'm1', 'PUT'), undefined);
  const down = (() => Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch;
  assert.equal(await sendWrong(down, 't', 'm1', 'PUT'), undefined);
});

test('6.C31: a press that is never answered is given up and not sent', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const silent = ((_: string, init: RequestInit) =>
    new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;
  let answer: WrongState | undefined | 'waiting' = 'waiting';
  const sent = sendWrong(silent, 't', 'm1', 'PUT').then((a) => (answer = a));
  t.mock.timers.tick(WRONG_WAITS_MS - 1);
  await Promise.resolve();
  assert.equal(answer, 'waiting');
  t.mock.timers.tick(1);
  await sent;
  assert.equal(answer, undefined);
});

/** A press held until the test answers it. */
function held() {
  const sent: WrongPress[] = [];
  let answer: (state: WrongState | undefined) => void = () => {};
  const send = (method: WrongPress) => {
    sent.push(method);
    return new Promise<WrongState | undefined>((resolve) => (answer = resolve));
  };
  return { sent, send, answer: (state: WrongState | undefined) => answer(state) };
}

test('6.C31: a press shows at once, one at a time, and then the server’s answer', async () => {
  forgetWrong();
  const h = held();
  let told = 0;
  const stop = subscribeWrong('m1', () => (told += 1));
  const first = pressWrong('m1', h.send);
  assert.deepEqual(wrongShown('m1'), { state: 'reported', failed: false });
  await pressWrong('m1', h.send);
  await pressWrong('m1', h.send);
  assert.deepEqual(h.sent, ['PUT']);
  // Another title has its own.
  assert.deepEqual(wrongShown('m2'), { state: null, failed: false });
  h.answer('checked');
  await first;
  assert.deepEqual(wrongShown('m1'), { state: 'checked', failed: false });
  assert.equal(told, 2);
  stop();
});

test('6.C31: a press that does not arrive goes back, and the next one makes it again', async () => {
  forgetWrong();
  const h = held();
  wrongRead('m1', 'reported');
  const first = pressWrong('m1', h.send);
  assert.deepEqual(wrongShown('m1'), { state: null, failed: false });
  h.answer(undefined);
  await first;
  assert.deepEqual(wrongShown('m1'), { state: 'reported', failed: true });
  const second = pressWrong('m1', h.send);
  assert.deepEqual(wrongShown('m1'), { state: null, failed: false });
  h.answer(null);
  await second;
  assert.deepEqual(wrongShown('m1'), { state: null, failed: false });
  assert.deepEqual(h.sent, ['DELETE', 'DELETE']);
});

test('6.C31: a read says the server’s word; the same one keeps "not sent", another drops it', async () => {
  forgetWrong();
  const h = held();
  const first = pressWrong('m1', h.send);
  h.answer(undefined);
  await first;
  wrongRead('m1', null, wrongClock());
  assert.deepEqual(wrongShown('m1'), { state: null, failed: true });
  // Left out, it says nothing.
  wrongRead('m1', undefined, wrongClock());
  assert.deepEqual(wrongShown('m1'), { state: null, failed: true });
  wrongRead('m1', 'corrected', wrongClock());
  assert.deepEqual(wrongShown('m1'), { state: 'corrected', failed: false });
});

test('6.C31: a read asked before the newest answer does not undo it', async () => {
  forgetWrong();
  const before = wrongClock();
  await pressWrong('m1', async () => 'reported');
  wrongRead('m1', null, before);
  assert.equal(wrongShown('m1').state, 'reported');
  wrongRead('m1', null, wrongClock());
  assert.equal(wrongShown('m1').state, null);
});

test('6.C31: a read while a press is on its way waits for it, and stands if it does not arrive', async () => {
  forgetWrong();
  const h = held();
  const first = pressWrong('m1', h.send);
  wrongRead('m1', 'corrected', wrongClock());
  assert.equal(wrongShown('m1').state, 'reported');
  h.answer(undefined);
  await first;
  // The server says another state by now: the press is moot.
  assert.deepEqual(wrongShown('m1'), { state: 'corrected', failed: false });
});
