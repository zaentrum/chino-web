// A press sent to another of the person's devices (lib/deviceSend.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASK_MS, START_WAIT_MS, sendAsk, type AskDeps } from './deviceSend.ts';

interface Sent {
  url: string;
  bearer: string;
  body: unknown;
  signal: AbortSignal;
}

function deps(answers: (Response | 'never' | 'no server')[], renewed?: string) {
  const sent: Sent[] = [];
  const d: AskDeps = {
    fetch: async (url, init) => {
      sent.push({
        url,
        bearer: (init.headers as Record<string, string>).Authorization,
        body: JSON.parse(String(init.body)),
        signal: init.signal!,
      });
      const next = answers.shift() ?? 'never';
      if (next === 'no server') throw new TypeError('failed');
      return next === 'never' ? new Promise<Response>(() => {}) : next;
    },
    bearer: () => 'one',
    renewBearer: async () => renewed,
  };
  return { d, sent };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

test('14.C18: a press goes to the device it names, by this one, the bearer in its header', async () => {
  const s = deps([json(200, { state: 'paused', positionSec: 12 })]);
  assert.equal(await sendAsk(s.d, 'd tv', { do: 'pause' }, 'd_me'), 'done');
  assert.deepEqual(
    s.sent.map(({ url, bearer, body }) => ({ url, bearer, body })),
    [{ url: '/api/v1/me/devices/d%20tv/ask', bearer: 'Bearer one', body: { by: 'd_me', do: 'pause' } }],
  );
});

test('14.C20: an ask goes with what it names, and its answer is told where it was done', async () => {
  const s = deps([json(200, { state: 'playing', positionSec: 1200 }), json(409, { error: 'device_refused', reason: 'not_now' })]);
  const told: unknown[] = [];
  s.d.answered = (body) => told.push(body);
  await sendAsk(s.d, 'd_tv', { do: 'seek', positionSec: 1200 }, 'd_me');
  await sendAsk(s.d, 'd_tv', { do: 'subtitles', track: null }, 'd_me');
  assert.deepEqual(
    s.sent.map((a) => a.body),
    [
      { by: 'd_me', do: 'seek', positionSec: 1200 },
      { by: 'd_me', do: 'subtitles', track: null },
    ],
  );
  assert.deepEqual(told, [{ state: 'playing', positionSec: 1200 }]);
});

test('14.C18: what the server answers a press with', async () => {
  const cases: [Response | 'no server', string][] = [
    [json(409, { error: 'device_refused', reason: 'cannot_play' }), 'cannot_play'],
    [json(409, { error: 'device_refused', reason: 'needs_click' }), 'needs_click'],
    [json(409, { error: 'device_refused', reason: 'not_now' }), 'silent'],
    [new Response('', { status: 409 }), 'silent'],
    [json(429, { error: 'too_many_asks' }), 'silent'],
    [json(404, { error: 'device_gone' }), 'no_answer'],
    [json(504, { error: 'device_no_answer' }), 'no_answer'],
    ['no server', 'no_answer'],
  ];
  for (const [answer, outcome] of cases) {
    const s = deps([answer]);
    assert.equal(await sendAsk(s.d, 'd_tv', { do: 'play' }, null), outcome);
    assert.deepEqual(s.sent[0].body, { do: 'play' });
    assert.equal(s.sent.length, 1);
  }
});

test('14.C18: a 401 is sent once more with a new bearer, and not without one', async () => {
  const again = deps([json(401, {}), json(200, {})], 'two');
  assert.equal(await sendAsk(again.d, 'd_tv', { do: 'play' }, 'd_me'), 'done');
  assert.deepEqual(
    again.sent.map((a) => a.bearer),
    ['Bearer one', 'Bearer two'],
  );
  const none = deps([json(401, {}), json(200, {})]);
  assert.equal(await sendAsk(none.d, 'd_tv', { do: 'play' }, 'd_me'), 'no_answer');
  assert.equal(none.sent.length, 1);
});

test('14.C18: a new bearer that comes after the 3 seconds sends nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = deps([json(401, {}), json(200, {})]);
  let renewed = (_: string) => {};
  s.d.renewBearer = () => new Promise((done) => (renewed = done));
  const done = sendAsk(s.d, 'd_tv', { do: 'play' }, 'd_me');
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(ASK_MS);
  assert.equal(await done, 'no_answer');
  renewed('two');
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  assert.equal(s.sent.length, 1);
});

test('14.C20: what the device answered, read once the 3 seconds are over, is not told', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const settled = async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  };
  let read = (_: unknown) => {};
  const s = deps([{ ok: true, status: 200, json: () => new Promise((done) => (read = done)) } as Response]);
  const told: unknown[] = [];
  s.d.answered = (body) => told.push(body);
  const done = sendAsk(s.d, 'd_tv', { do: 'forward' }, 'd_me');
  await settled();
  t.mock.timers.tick(ASK_MS);
  assert.equal(await done, 'no_answer');
  read({ state: 'playing', positionSec: 5 });
  await settled();
  assert.deepEqual(told, []);
});

test('14.C18: no answer after 3 seconds: the request is given up, and nothing is sent again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = deps(['never']);
  let outcome: string | null = null;
  const done = sendAsk(s.d, 'd_tv', { do: 'pause' }, 'd_me').then((o) => (outcome = o));
  await Promise.resolve();
  t.mock.timers.tick(ASK_MS - 1);
  await Promise.resolve();
  assert.equal(outcome, null);
  assert.equal(s.sent[0].signal.aborted, false);
  t.mock.timers.tick(1);
  await done;
  assert.equal(outcome, 'no_answer');
  assert.equal(s.sent[0].signal.aborted, true);
  assert.equal(s.sent.length, 1);
});

test('14.C24: a start is waited for longer than the server waits for it, and then given up', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = deps(['never']);
  let outcome: string | null = null;
  const done = sendAsk(s.d, 'd_tv', { do: 'start', itemId: 'title-1' }, 'd_me').then((o) => (outcome = o));
  await Promise.resolve();
  // The server's 20 seconds, and its word of them.
  t.mock.timers.tick(START_WAIT_MS - 1);
  await Promise.resolve();
  assert.ok(START_WAIT_MS > 20_000);
  assert.equal(outcome, null);
  assert.equal(s.sent[0].signal.aborted, false);
  t.mock.timers.tick(1);
  await done;
  assert.equal(outcome, 'no_answer');
  assert.equal(s.sent[0].signal.aborted, true);
  assert.equal(s.sent.length, 1);
});
