// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// The play session of spec/portal/people.md (A play session), against a
// stand-in of chino-api's three routes, on a clock moved by hand.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAT_RETRY_MS,
  CHANGE_GAP_MS,
  HANDOVER_KEY,
  HANDOVER_MS,
  KEEPS_SESSIONS_KEY,
  OPEN_LIMIT_MS,
  PLAYING_TAB_KEY,
  PlaySession,
  SESSIONS_URL,
  askAgain,
  refusalCode,
  reportOf,
  retryAfterMs,
  serverKeepsSessions,
  withPass,
  type PlayKind,
  type PlayReport,
  type PlaySessionState,
} from './playSession.ts';

const tokenOf = (sub: string) => `header.${Buffer.from(JSON.stringify({ sub })).toString('base64')}.signature`;
const BEARER = tokenOf('anna');

interface Asked {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
  authorization: string | undefined;
  keepalive: boolean;
  signal: AbortSignal | null | undefined;
}

interface Answer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/** chino-api's session routes: opens s1, s2, …, beats and ends answer 204.
 *  `answer` overrides; 'silence' never answers, 'down' is no server. */
function server() {
  const asked: Asked[] = [];
  let opened = 0;
  const it = {
    asked,
    answer: null as null | ((a: Asked) => Answer | 'silence' | 'down' | Promise<Answer> | undefined),
    fetch: async (url: string, init: RequestInit): Promise<Response> => {
      const a: Asked = {
        method: init.method ?? 'GET',
        path: url,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
        authorization: (init.headers as Record<string, string>)?.Authorization,
        keepalive: init.keepalive === true,
        signal: init.signal,
      };
      asked.push(a);
      let answer = it.answer?.(a);
      if (answer === 'silence') return new Promise<never>(() => {});
      if (answer === 'down') throw new TypeError('Failed to fetch');
      if (!answer) {
        if (url === SESSIONS_URL) {
          opened += 1;
          answer = { status: 201, body: { id: `s${opened}`, stream: `pass${opened}`, beatSeconds: 30, expiresAt: 'x' } };
        } else {
          answer = { status: 204 };
        }
      }
      const r = await answer;
      return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: r.headers });
    },
    paths: () => asked.map((a) => `${a.method} ${a.path.slice(SESSIONS_URL.length) || '/'}`),
    beats: () => asked.filter((a) => a.path.endsWith('/beat')),
  };
  return it;
}

function memory() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const DEVICE = { id: '0123456789abcdef0123456789abcdef', name: 'Firefox on Linux', kind: 'computer' };

function player(
  srv: ReturnType<typeof server>,
  o: {
    kind?: PlayKind;
    tab?: string;
    local?: ReturnType<typeof memory>;
    session?: ReturnType<typeof memory>;
    bearer?: string;
    mayWrite?: boolean;
    from?: string | null;
  } = {},
) {
  const local = o.local ?? memory();
  const session = o.session ?? memory();
  const p = new PlaySession({
    kind: o.kind ?? 'play',
    fetch: srv.fetch,
    bearer: () => o.bearer ?? BEARER,
    mayWrite: () => o.mayWrite ?? true,
    device: () => DEVICE,
    client: 'chino-web',
    tab: o.tab ?? 'tab-1',
    local,
    session,
    from: o.from,
  });
  const at: { report: PlayReport; states: PlaySessionState[]; renewed: (string | null)[] } = {
    report: { state: 'playing', positionSec: 12, height: 1080 },
    states: [],
    renewed: [],
  };
  p.report = () => at.report;
  p.onRenew = (next) => at.renewed.push(next);
  p.subscribe((s) => at.states.push(s));
  return { p, at, local, session };
}

/** What the answers on their way set in motion. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  return async (ms: number) => {
    await settle();
    t.mock.timers.tick(ms);
    await settle();
  };
}

test('a player opens its session before it plays: the title, the device and the client, the bearer in the header alone', async (t) => {
  clock(t);
  const srv = server();
  const { p, local } = player(srv);
  assert.deepEqual(p.state, { kind: 'opening' });
  await p.start({ itemId: 'title-1' });
  assert.deepEqual(p.state, { kind: 'open', pass: 'pass1' });
  assert.equal(p.pass(), 'pass1');
  assert.equal(srv.asked.length, 1);
  assert.equal(srv.asked[0].method, 'POST');
  assert.equal(srv.asked[0].path, '/api/v1/play/sessions');
  assert.equal(srv.asked[0].authorization, `Bearer ${BEARER}`);
  assert.deepEqual(srv.asked[0].body, { kind: 'play', itemId: 'title-1', extraId: null, device: DEVICE, client: 'chino-web' });
  assert.equal(serverKeepsSessions(local), true);
  p.close();
});

test('the beat: every beatSeconds, playing or paused, and the title again only when it is another one', async (t) => {
  const pass = clock(t);
  const srv = server();
  const { p, at } = player(srv, { kind: 'zap' });
  await p.start({ itemId: 'title-1' });
  await pass(29_999);
  assert.equal(srv.beats().length, 0);
  await pass(1);
  assert.deepEqual(srv.beats()[0].path, `${SESSIONS_URL}/s1/beat`);
  assert.deepEqual(srv.beats()[0].body, { state: 'playing', positionSec: 12, height: 1080 });
  assert.equal(srv.beats()[0].authorization, `Bearer ${BEARER}`);
  at.report = { state: 'paused' };
  await pass(30_000);
  assert.deepEqual(srv.beats()[1].body, { state: 'paused' });
  p.setTitle({ itemId: 'title-2', extraId: 'extra-9' });
  await pass(30_000);
  assert.deepEqual(srv.beats()[2].body, { state: 'paused', itemId: 'title-2', extraId: 'extra-9' });
  await pass(30_000);
  assert.deepEqual(srv.beats()[3].body, { state: 'paused' });
  // One session for all of it.
  assert.equal(srv.asked.filter((a) => a.path === SESSIONS_URL).length, 1);
  p.close();
});

test('a beat that is overdue goes on tick: a timer slowed or stopped does not lose the session', async (t) => {
  // Only the date moves: the beat's timer never fires, as in a frozen tab.
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const srv = server();
  const { p } = player(srv);
  // setTimeout is the real one here: stopped whatever the test says.
  t.after(() => p.close());
  await p.start({ itemId: 'title-1' });
  t.mock.timers.tick(29_000);
  p.tick();
  await settle();
  assert.equal(srv.beats().length, 0);
  t.mock.timers.tick(1_000);
  p.tick();
  p.tick();
  await settle();
  assert.equal(srv.beats().length, 1);
});

for (const [name, answer] of [
  ['no server', 'down'],
  ['a failing server', { status: 500 }],
  ['a server with no database for sessions', { status: 503, body: { error: 'no database' } }],
  ['a session needed elsewhere', { status: 403, body: { error: 'forbidden' } }],
] as const) {
  test(`${name}: the player plays without a session, and no beat follows`, async (t) => {
    const pass = clock(t);
    const srv = server();
    srv.answer = () => answer;
    const { p } = player(srv);
    await p.start({ itemId: 'title-1' });
    assert.deepEqual(p.state, { kind: 'none' });
    assert.equal(p.pass(), null);
    await pass(120_000);
    assert.equal(srv.asked.length, 1);
    p.close();
    assert.equal(srv.asked.length, 1);
  });
}

test('a server from before the sessions (404 without a code): plays as before, and is no longer taken to keep them', async (t) => {
  clock(t);
  const srv = server();
  srv.answer = () => ({ status: 404 });
  const local = memory();
  local.setItem(KEEPS_SESSIONS_KEY, '1');
  const { p } = player(srv, { local });
  await p.start({ itemId: 'title-1' });
  assert.deepEqual(p.state, { kind: 'none' });
  assert.equal(serverKeepsSessions(local), false);
  p.close();
});

test('an opening with no answer is waited for 5 s; a session that opens after that is closed again', async (t) => {
  const pass = clock(t);
  const srv = server();
  let answer: (a: Answer) => void = () => {};
  srv.answer = (a) => (a.method === 'POST' ? new Promise<Answer>((r) => (answer = r)) : undefined);
  const { p } = player(srv);
  const started = p.start({ itemId: 'title-1' });
  await pass(OPEN_LIMIT_MS - 1);
  assert.deepEqual(p.state, { kind: 'opening' });
  await pass(1);
  await started;
  assert.deepEqual(p.state, { kind: 'none' });
  answer({ status: 201, body: { id: 'late', stream: 'late-pass', beatSeconds: 30 } });
  await settle();
  assert.deepEqual(srv.paths(), ['POST /', 'DELETE /late']);
  assert.equal(p.pass(), null);
  p.close();
});

test('an opening answered "account busy" is sent once more after its Retry-After', async (t) => {
  const pass = clock(t);
  const srv = server();
  let n = 0;
  srv.answer = () => (n++ === 0 ? { status: 503, headers: { 'Retry-After': '1' } } : undefined);
  const { p } = player(srv);
  const started = p.start({ itemId: 'title-1' });
  await pass(999);
  assert.equal(srv.asked.length, 1);
  await pass(1);
  await started;
  assert.deepEqual(p.state, { kind: 'open', pass: 'pass1' });
  p.close();
});

test('the two clear refusals: too many streams, with them listed; a title that is not there', async (t) => {
  clock(t);
  const srv = server();
  const sessions = [{ id: 'other', device: { name: 'Living room', kind: 'tv' }, title: 'A title', state: 'playing', startedAt: 'x' }];
  srv.answer = () => ({ status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions } });
  const busy = player(srv);
  await busy.p.start({ itemId: 'title-1' });
  assert.deepEqual(busy.p.state, { kind: 'busy', maxStreams: 1, sessions });
  busy.p.close();
  srv.answer = () => ({ status: 404, body: { error: 'title_not_found' } });
  const gone = player(srv);
  await gone.p.start({ itemId: 'title-1' });
  assert.deepEqual(gone.p.state, { kind: 'missing' });
  // Zap goes on to the next card: that one is asked for.
  srv.answer = null;
  gone.p.setTitle({ itemId: 'title-2' });
  await settle();
  assert.deepEqual(gone.p.state, { kind: 'open', pass: 'pass1' });
  assert.equal(srv.asked.at(-1)?.body?.itemId, 'title-2');
  gone.p.close();
});

test('stopping one of the listed streams ends it and opens this player\'s session; a stop that fails leaves the dialog', async (t) => {
  clock(t);
  const srv = server();
  let full = true;
  srv.answer = (a) => {
    if (a.method === 'DELETE' && a.path.endsWith('/broken')) return { status: 500 };
    if (a.method === 'DELETE') {
      full = false;
      return undefined;
    }
    return full ? { status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions: [{ id: 'other' }] } } : undefined;
  };
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  assert.deepEqual(await p.stopStream('broken'), { ok: false, status: 500 });
  assert.equal(p.state.kind, 'busy');
  assert.deepEqual(await p.stopStream('other'), { ok: true });
  assert.deepEqual(p.state, { kind: 'open', pass: 'pass1' });
  assert.deepEqual(srv.paths(), ['POST /', 'DELETE /broken', 'DELETE /other', 'POST /']);
  p.close();
});

for (const by of ['admin', 'self'] as const) {
  test(`410 by ${by}: the stream was stopped; no other session and no more beats`, async (t) => {
    const pass = clock(t);
    const srv = server();
    srv.answer = (a) =>
      a.path.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by, ...(by === 'admin' ? { name: 'Alex Urban' } : {}) } } : undefined;
    const { p, at } = player(srv);
    await p.start({ itemId: 'title-1' });
    await pass(30_000);
    assert.deepEqual(p.state, { kind: 'stopped', by, name: by === 'admin' ? 'Alex Urban' : undefined, here: false });
    assert.equal(p.pass(), null);
    assert.deepEqual(at.renewed, []);
    await pass(120_000);
    assert.deepEqual(srv.paths(), ['POST /', 'POST /s1/beat']);
    p.close();
    assert.equal(srv.asked.length, 2);
  });
}

test('410 self with another tab of this browser as the one that opened last: stopped here, not from another device', async (t) => {
  const pass = clock(t);
  const srv = server();
  const local = memory();
  const first = player(srv, { local, tab: 'tab-1' });
  await first.p.start({ itemId: 'title-1' });
  const second = player(srv, { local, tab: 'tab-2' });
  await second.p.start({ itemId: 'title-2' });
  srv.answer = (a) => (a.path === `${SESSIONS_URL}/s1/beat` ? { status: 410, body: { error: 'session_ended', by: 'self' } } : undefined);
  await pass(30_000);
  assert.deepEqual(first.p.state, { kind: 'stopped', by: 'self', name: undefined, here: true });
  assert.equal(second.p.state.kind, 'open');
  first.p.close();
  second.p.close();
});

test('410 timeout: another session is opened without a word, for the same title, and the new pass is told', async (t) => {
  const pass = clock(t);
  const srv = server();
  let ran = true;
  srv.answer = (a) => (a.path.endsWith('/beat') && ran ? ((ran = false), { status: 410, body: { error: 'session_ended', by: 'timeout' } }) : undefined);
  const { p, at } = player(srv);
  await p.start({ itemId: 'title-1' });
  p.setTitle({ itemId: 'title-2' });
  await pass(30_000);
  assert.deepEqual(p.state, { kind: 'open', pass: 'pass2' });
  assert.deepEqual(at.renewed, ['pass2']);
  assert.deepEqual(at.states.map((s) => s.kind), ['open', 'open']);
  assert.equal(srv.asked.at(-1)?.body?.itemId, 'title-2');
  await pass(30_000);
  assert.equal(srv.asked.at(-1)?.path, `${SESSIONS_URL}/s2/beat`);
  p.close();
});

test('a paused player whose session ran out leaves the device to the tab that plays, and opens again when it plays', async (t) => {
  const pass = clock(t);
  const srv = server();
  srv.answer = (a) => (a.path === `${SESSIONS_URL}/s1/beat` ? { status: 410, body: { error: 'session_ended', by: 'timeout' } } : undefined);
  const local = memory();
  const first = player(srv, { local, tab: 'tab-1' });
  await first.p.start({ itemId: 'title-1' });
  first.at.report = { state: 'paused' };
  local.setItem(PLAYING_TAB_KEY, 'tab-2');
  await pass(30_000);
  assert.equal(await first.p.check(), 'unknown');
  await pass(120_000);
  first.p.tick();
  await settle();
  assert.deepEqual(srv.paths(), ['POST /', 'POST /s1/beat']);
  first.p.resume();
  await settle();
  assert.deepEqual(first.p.state, { kind: 'open', pass: 'pass2' });
  assert.equal(local.getItem(PLAYING_TAB_KEY), 'tab-1');
  first.p.close();
});

test('a session that runs out as soon as it opens, twice: the player plays without one', async (t) => {
  const pass = clock(t);
  const srv = server();
  srv.answer = (a) => (a.path.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by: 'timeout' } } : undefined);
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  assert.equal(await p.check(), 'renewed');
  await pass(1_000);
  assert.equal(await p.check(), 'renewed');
  assert.deepEqual(p.state, { kind: 'none' });
  assert.equal(srv.asked.filter((a) => a.path === SESSIONS_URL).length, 2);
  p.close();
});

test('a beat that gets no answer is sent again 5 s later, a 503 after its Retry-After; the session stays', async (t) => {
  const pass = clock(t);
  const srv = server();
  const answers: (Answer | 'down')[] = ['down', { status: 503, headers: { 'Retry-After': '2' } }, { status: 204 }];
  srv.answer = (a) => (a.path.endsWith('/beat') ? answers.shift() : undefined);
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  await pass(30_000);
  await pass(4_999);
  assert.equal(srv.beats().length, 1);
  await pass(1);
  assert.equal(srv.beats().length, 2);
  await pass(1_999);
  assert.equal(srv.beats().length, 2);
  await pass(1);
  assert.equal(srv.beats().length, 3);
  assert.deepEqual(p.state, { kind: 'open', pass: 'pass1' });
  p.close();
});

test('leaving: the session is ended with a request that outlives the page, and one that opens after that too', async (t) => {
  clock(t);
  const srv = server();
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  p.close();
  p.close();
  assert.deepEqual(srv.paths(), ['POST /', 'DELETE /s1']);
  assert.equal(srv.asked[1].keepalive, true);
  assert.equal(srv.asked[1].authorization, `Bearer ${BEARER}`);

  const slow = server();
  let answer: (a: Answer) => void = () => {};
  slow.answer = (a) => (a.method === 'POST' ? new Promise<Answer>((r) => (answer = r)) : undefined);
  const left = player(slow);
  const started = left.p.start({ itemId: 'title-1' });
  await settle();
  left.p.close();
  answer({ status: 201, body: { id: 's9', stream: 'p9', beatSeconds: 30 } });
  await started;
  await settle();
  assert.deepEqual(slow.paths(), ['POST /', 'DELETE /s9']);
});

test('a player that leaves before it asked opens nothing; a page shown again opens another', async (t) => {
  clock(t);
  const srv = server();
  const early = player(srv);
  const started = early.p.start({ itemId: 'title-1' });
  early.p.close();
  await started;
  assert.equal(srv.asked.length, 0);

  const { p, at } = player(srv);
  await p.start({ itemId: 'title-1' });
  p.close();
  p.revive();
  await settle();
  assert.deepEqual(p.state, { kind: 'open', pass: 'pass2' });
  assert.deepEqual(at.renewed, ['pass2']);
  p.close();
});

test('another account than the tab\'s writes nothing', async (t) => {
  clock(t);
  const srv = server();
  const { p } = player(srv, { mayWrite: false });
  await p.start({ itemId: 'title-1' });
  assert.deepEqual(p.state, { kind: 'none' });
  assert.equal(srv.asked.length, 0);
  p.close();
});

test('the next episode\'s page takes up the session: not closed, not opened again, the next beat names the episode', async (t) => {
  const pass = clock(t);
  const srv = server();
  const tab = memory();
  const first = player(srv, { session: tab });
  await first.p.start({ itemId: 'episode-1' });
  first.p.handOver();
  first.p.close();
  assert.deepEqual(srv.paths(), ['POST /']);
  const next = player(srv, { session: tab });
  await next.p.start({ itemId: 'episode-2' });
  await settle();
  assert.deepEqual(next.p.state, { kind: 'open', pass: 'pass1' });
  assert.deepEqual(srv.paths(), ['POST /', 'POST /s1/beat']);
  assert.equal(srv.beats()[0].body?.itemId, 'episode-2');
  assert.equal(tab.getItem(HANDOVER_KEY), null);
  await pass(30_000);
  assert.equal(srv.beats().length, 2);
  next.p.close();
  assert.equal(srv.asked.at(-1)?.method, 'DELETE');
});

test('a handed-over session is not taken by another account, another kind of player, or late', async (t) => {
  const pass = clock(t);
  for (const [o, wait] of [
    [{ bearer: tokenOf('ben') }, 0],
    [{ kind: 'zap' as const }, 0],
    [{}, HANDOVER_MS],
  ] as const) {
    const srv = server();
    const tab = memory();
    const first = player(srv, { session: tab });
    await first.p.start({ itemId: 'episode-1' });
    first.p.handOver();
    first.p.close();
    await pass(wait);
    const next = player(srv, { ...o, session: tab });
    await next.p.start({ itemId: 'episode-2' });
    assert.deepEqual(srv.paths(), ['POST /', 'POST /'], JSON.stringify(o));
    next.p.close();
  }
});

test('a beat with no answer is given up after 10 s, and the next one goes: a later refusal is still heard', async (t) => {
  const pass = clock(t);
  const srv = server();
  let silent = true;
  srv.answer = (a) => (a.path.endsWith('/beat') && silent ? 'silence' : undefined);
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  await pass(30_000);
  // What a refused request asks while the beat is on its way.
  let answered: string | undefined;
  void p.check().then((r) => (answered = r));
  await pass(9_999);
  assert.equal(answered, undefined);
  await pass(1);
  assert.equal(answered, 'unknown');
  assert.equal(srv.beats()[0].signal?.aborted, true);
  silent = false;
  await pass(5_000);
  assert.equal(srv.beats().length, 2);
  assert.equal(await p.check(), 'alive');
  p.close();
});

test('a stop and a closing with no answer are given up after 10 s', async (t) => {
  const pass = clock(t);
  const srv = server();
  srv.answer = (a) => {
    if (a.method === 'DELETE') return 'silence';
    return a.path === SESSIONS_URL && a.body?.itemId === 'title-1'
      ? { status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions: [{ id: 'other' }] } }
      : undefined;
  };
  const busy = player(srv);
  await busy.p.start({ itemId: 'title-1' });
  let stopped: unknown;
  void busy.p.stopStream('other').then((r) => (stopped = r));
  await pass(10_000);
  assert.deepEqual(stopped, { ok: false, status: null });
  const open = player(srv);
  await open.p.start({ itemId: 'title-2' });
  open.p.close();
  const closing = srv.asked.at(-1);
  assert.equal(closing?.signal?.aborted, false);
  await pass(10_000);
  assert.equal(closing?.signal?.aborted, true);
  busy.p.close();
});

test('after a lost session an opening that fails is tried again, with growing pauses, until one opens', async (t) => {
  const pass = clock(t);
  const srv = server();
  let lost = false;
  let failing = true;
  srv.answer = (a) => {
    if (a.path.endsWith('/beat') && !lost) {
      lost = true;
      return { status: 410, body: { error: 'session_ended', by: 'timeout' } };
    }
    return a.path === SESSIONS_URL && lost && failing ? { status: 502 } : undefined;
  };
  const { p, at } = player(srv);
  const openings = () => srv.asked.filter((a) => a.path === SESSIONS_URL).length;
  await p.start({ itemId: 'title-1' });
  await pass(30_000);
  assert.deepEqual(p.state, { kind: 'none' });
  assert.equal(openings(), 2);
  for (const wait of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
    const before = openings();
    await pass(wait - 1);
    assert.equal(openings(), before, `before ${wait}`);
    await pass(1);
    assert.equal(openings(), before + 1, `after ${wait}`);
  }
  failing = false;
  await pass(60_000);
  assert.equal(p.state.kind, 'open');
  assert.deepEqual(at.renewed, [null, 'pass2']);
  p.close();
});

test('a title that plays on is not stopped by the limit: a try refused as too many is made again', async (t) => {
  const pass = clock(t);
  const srv = server();
  let lost = false;
  let full = true;
  srv.answer = (a) => {
    if (a.path.endsWith('/beat') && !lost) {
      lost = true;
      return { status: 410, body: { error: 'session_ended', by: 'timeout' } };
    }
    return a.path === SESSIONS_URL && lost && full ? { status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions: [] } } : undefined;
  };
  const { p, at } = player(srv);
  await p.start({ itemId: 'title-1' });
  await pass(30_000);
  assert.deepEqual(p.state, { kind: 'none' });
  await pass(5_000);
  assert.deepEqual(p.state, { kind: 'none' });
  assert.equal(srv.asked.filter((a) => a.path === SESSIONS_URL).length, 3);
  full = false;
  await pass(10_000);
  assert.equal(p.state.kind, 'open');
  assert.ok(!at.states.some((s) => s.kind === 'busy'));
  p.close();
});

for (const [name, failsFirst] of [
  ['tried again after an opening that failed', true],
  ['made at once after the session ran out', false],
] as const) {
  test(`a title that plays on is not taken down by "not found" to the opening ${name}`, async (t) => {
    const pass = clock(t);
    const srv = server();
    let lost = false;
    let failing: boolean = failsFirst;
    let found = false;
    srv.answer = (a) => {
      if (a.path.endsWith('/beat') && !lost) {
        lost = true;
        return { status: 410, body: { error: 'session_ended', by: 'timeout' } };
      }
      if (a.path !== SESSIONS_URL || !lost || found) return undefined;
      if (failing) return (failing = false), { status: 502 };
      return { status: 404, body: { error: 'title_not_found' } };
    };
    const { p, at } = player(srv);
    await p.start({ itemId: 'title-1' });
    await pass(30_000);
    await pass(5_000);
    assert.deepEqual(p.state, { kind: 'none' });
    assert.ok(!at.states.some((s) => s.kind === 'missing'));
    found = true;
    await pass(60_000);
    assert.equal(p.state.kind, 'open');
    p.close();
  });
}

for (const [name, answer, failedAfter] of [
  ['a 502', { status: 502 }, 1_000],
  ['no answer', 'silence', 5_000],
] as const) {
  test(`a first opening that gets ${name} from a server known to keep sessions is tried again`, async (t) => {
    const pass = clock(t);
    const srv = server();
    let failing = true;
    srv.answer = () => (failing ? answer : undefined);
    const local = memory();
    local.setItem(KEEPS_SESSIONS_KEY, '1');
    const { p } = player(srv, { local });
    void p.start({ itemId: 'title-1' });
    await pass(failedAfter);
    assert.deepEqual(p.state, { kind: 'none' });
    failing = false;
    await pass(5_000);
    assert.equal(p.state.kind, 'open');
    p.close();
  });
}

/** An answer a test gives when it says so. */
function later() {
  let give = (_: Answer) => {};
  const answer = new Promise<Answer>((done) => (give = done));
  return { answer, give: (a: Answer) => give(a) };
}
const openings = (srv: ReturnType<typeof server>) => srv.asked.filter((a) => a.path === SESSIONS_URL).length;

test('a page that is left opens nothing more, also when a stop it asked for is answered after', async (t) => {
  clock(t);
  const srv = server();
  const stopping = later();
  srv.answer = (a) => {
    if (a.method === 'DELETE') return stopping.answer;
    return openings(srv) === 1 ? { status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions: [{ id: 'other' }] } } : undefined;
  };
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  void p.stopStream('other');
  await settle();
  p.close();
  stopping.give({ status: 204 });
  await settle();
  assert.equal(openings(srv), 1);
});

test('a session handed to the next episode is not opened again by the page that goes', async (t) => {
  const pass = clock(t);
  const srv = server();
  srv.answer = (a) => (a.path.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by: 'timeout' } } : undefined);
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  p.handOver();
  await pass(30_000);
  assert.equal(srv.asked.filter((a) => a.path === SESSIONS_URL).length, 1);
  p.close();
});

/** A beat on its way while another session is opened: the beat is answered
 *  410 `by` first, then the opening. */
async function beatDuringReopen(by: string) {
  const srv = server();
  const beat = later();
  const second = later();
  srv.answer = (a) => {
    if (a.path.endsWith('/s1/beat')) return beat.answer;
    return a.path === SESSIONS_URL && openings(srv) === 2 ? second.answer : undefined;
  };
  const { p, at } = player(srv);
  await p.start({ itemId: 'title-1' });
  void p.check();
  void p.reopen();
  await settle();
  beat.give({ status: 410, body: { error: 'session_ended', by } });
  await settle();
  second.give({ status: 201, body: { id: 's2', stream: 'pass2', beatSeconds: 30 } });
  await settle();
  return { srv, p, at };
}

for (const by of ['self', 'timeout']) {
  test(`a beat of the session being replaced, answered "${by}", is not looked at`, async (t) => {
    clock(t);
    const { srv, p, at } = await beatDuringReopen(by);
    assert.ok(!at.states.some((s) => s.kind === 'stopped'));
    assert.deepEqual(p.state, { kind: 'open', pass: 'pass2' });
    assert.equal(openings(srv), 2);
    p.close();
  });
}

test('an admin\'s stop that arrives while another session is being opened stands', async (t) => {
  clock(t);
  const { srv, p } = await beatDuringReopen('admin');
  assert.equal(p.state.kind, 'stopped');
  // The one opened meanwhile is closed.
  assert.ok(srv.asked.some((a) => a.method === 'DELETE' && a.path === `${SESSIONS_URL}/s2`));
  p.close();
});

const OVERTAKEN = { status: 410, body: { error: 'session_ended', by: 'self' } };

test('a first opening overtaken by a newer one of this device shows nothing, and is tried again', async (t) => {
  const pass = clock(t);
  const srv = server();
  let first = true;
  srv.answer = () => (first ? ((first = false), OVERTAKEN) : undefined);
  const { p, at } = player(srv);
  await p.start({ itemId: 'title-1' });
  assert.deepEqual(p.state, { kind: 'none' });
  await pass(5_000);
  assert.equal(p.state.kind, 'open');
  assert.ok(!at.states.some((s) => s.kind === 'stopped'));
  p.close();
});

test('overtaken by another tab of this browser: nothing is asked by itself, the next act here opens one', async (t) => {
  const pass = clock(t);
  const srv = server();
  const local = memory();
  let first = true;
  // The other tab opened after this one asked.
  srv.answer = () => (first ? ((first = false), local.setItem(PLAYING_TAB_KEY, 'tab-2'), OVERTAKEN) : undefined);
  const { p, at } = player(srv, { local });
  await p.start({ itemId: 'title-1' });
  assert.deepEqual(p.state, { kind: 'none' });
  at.report = { state: 'playing', positionSec: 1 };
  await pass(600_000);
  p.tick();
  p.resume();
  await p.check();
  p.close();
  p.revive();
  await settle();
  assert.equal(openings(srv), 1);
  p.act();
  await settle();
  assert.equal(p.state.kind, 'open');
  assert.equal(openings(srv), 2);
  p.close();
});

test('overtaken by another tab: the next title here opens one', async (t) => {
  clock(t);
  const srv = server();
  const local = memory();
  let first = true;
  srv.answer = () => (first ? ((first = false), local.setItem(PLAYING_TAB_KEY, 'tab-2'), OVERTAKEN) : undefined);
  const { p } = player(srv, { local, kind: 'zap' });
  await p.start({ itemId: 'title-1' });
  p.setTitle({ itemId: 'title-2' });
  await settle();
  assert.equal(p.state.kind, 'open');
  assert.equal(srv.asked.at(-1)?.body?.itemId, 'title-2');
  p.close();
});

test('left while it was opening, and shown again: it opens, and does not wait for good', async (t) => {
  clock(t);
  const srv = server();
  let answer: (a: Answer) => void = () => {};
  srv.answer = (a) => (a.method === 'POST' ? new Promise<Answer>((r) => (answer = r)) : undefined);
  const { p } = player(srv);
  const started = p.start({ itemId: 'title-1' });
  await settle();
  p.close();
  answer({ status: 201, body: { id: 'early', stream: 'early-pass', beatSeconds: 30 } });
  await started;
  await settle();
  srv.answer = null;
  p.revive();
  await settle();
  assert.equal(p.state.kind, 'open');
  assert.deepEqual(srv.paths(), ['POST /', 'DELETE /early', 'POST /']);
  p.close();
});

for (const status of [401, 500]) {
  test(`a beat answered ${status} again and again goes back to the beat's pace after three tries`, async (t) => {
    const pass = clock(t);
    const srv = server();
    srv.answer = (a) => (a.path.endsWith('/beat') ? { status } : undefined);
    const { p } = player(srv);
    await p.start({ itemId: 'title-1' });
    await pass(30_000);
    for (let n = 2; n <= 4; n++) {
      await pass(5_000);
      assert.equal(srv.beats().length, n);
    }
    await pass(29_999);
    assert.equal(srv.beats().length, 4);
    await pass(1);
    assert.equal(srv.beats().length, 5);
    p.close();
  });
}

test('14.C24: an opening that takes over names the session in from, and says what the server answered for it', async (t) => {
  clock(t);
  const srv = server();
  let waits = true;
  let opened = 0;
  srv.answer = (a) =>
    a.path === SESSIONS_URL ? { status: 201, body: { id: `n${++opened}`, stream: `p${opened}`, from: waits ? 'old-1' : null } } : undefined;
  const { p } = player(srv, { from: 'old-1' });
  await p.start({ itemId: 'title-1' });
  assert.equal(srv.asked[0].body?.from, 'old-1');
  assert.equal(p.id(), 'n1');
  assert.equal(p.takes(), 'old-1');
  // Taken: a later opening names none.
  p.tookOver();
  assert.equal(p.takes(), null);
  waits = false;
  await p.reopen();
  assert.ok(!('from' in srv.asked.at(-1)!.body!));
  assert.equal(p.id(), 'n2');
  p.close();
});

test('14.C24: an opening with from that the server answers with null waits for nothing', async (t) => {
  clock(t);
  const srv = server();
  srv.answer = (a) => (a.path === SESSIONS_URL ? { status: 201, body: { id: 'n1', stream: 'p1', from: null } } : undefined);
  const { p } = player(srv, { from: 'old-1' });
  await p.start({ itemId: 'title-1' });
  assert.equal(p.takes(), null);
  p.close();
});

test('14.C24: told that the title was moved, a player is done with: nothing is opened, closed or shown', async (t) => {
  const pass = clock(t);
  const srv = server();
  srv.answer = (a) => (a.path.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by: 'self', moved: true } } : undefined);
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  await pass(30_000);
  assert.deepEqual(p.state, { kind: 'moved' });
  p.tick();
  await pass(120_000);
  assert.equal(await p.reopen(), 'unknown');
  p.close();
  assert.deepEqual(srv.paths(), ['POST /', 'POST /s1/beat']);
});

test('14.C24: a session given up for another device is left to the server: no beat and no closing from here', async (t) => {
  const pass = clock(t);
  const srv = server();
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  p.handOff();
  p.changed();
  p.tick();
  assert.equal(await p.check(), 'unknown');
  await pass(120_000);
  p.close();
  assert.deepEqual(srv.paths(), ['POST /']);
});

test('a pass replaces the ?stream= of an address and nothing else of it', () => {
  assert.equal(withPass('/a/b.m4s?stream=old', 'new'), '/a/b.m4s?stream=new');
  assert.equal(
    withPass('https://h/api/v1/items/x/play/master.m3u8?caps=hvc%2Cac3&stream=old.1&q=high#t', 'n+w/'),
    'https://h/api/v1/items/x/play/master.m3u8?caps=hvc%2Cac3&stream=n%2Bw%2F&q=high#t',
  );
  assert.equal(withPass('/a/b.m4s?q=high', 'new'), '/a/b.m4s?q=high');
  assert.equal(withPass('/a/upstream=1', 'new'), '/a/upstream=1');
});

test('a 503 of a play request is asked again after its Retry-After, at most three times', async (t) => {
  const pass = clock(t);
  let asked = 0;
  const done = askAgain(async () => new Response('', { status: ++asked < 3 ? 503 : 200, headers: { 'Retry-After': '1' } }));
  await pass(1_000);
  await pass(1_000);
  assert.equal((await done).status, 200);
  assert.equal(asked, 3);
  asked = 0;
  const never = askAgain(async () => (asked++, new Response('', { status: 503, headers: { 'Retry-After': '1' } })));
  // Waited past a fourth and a fifth: neither is asked.
  for (let i = 0; i < 6; i++) await pass(1_000);
  assert.equal(asked, 3);
  assert.equal((await never).status, 503);
  assert.equal(retryAfterMs('1'), 1_000);
  assert.equal(retryAfterMs('3600'), null);
  assert.equal(retryAfterMs('Wed, 21 Oct 2026 07:28:00 GMT'), null);
  assert.equal(retryAfterMs(null), null);
});

test('the code of a refusal is read off an XHR of either response type', () => {
  const body = '{"error":"session_ended","by":"admin"}';
  assert.equal(refusalCode({ response: body }), 'session_ended');
  assert.equal(refusalCode({ response: new TextEncoder().encode(body).buffer }), 'session_ended');
  assert.equal(refusalCode({ response: 'not found' }), '');
  assert.equal(refusalCode({ response: null }), '');
  assert.equal(refusalCode(undefined), '');
});

test('a change goes in a beat of its own at once, and no two closer than half a second', async (t) => {
  const pass = clock(t);
  const srv = server();
  const { p, at } = player(srv);
  await p.start({ itemId: 'title-1' });
  await pass(2_000);
  at.report = { state: 'paused', positionSec: 14 };
  p.changed();
  await pass(0);
  assert.deepEqual(srv.beats().map((b) => b.body), [{ state: 'paused', positionSec: 14 }]);
  // A volume dragged: one more, CHANGE_GAP_MS after, with the last value.
  for (let volume = 80; volume > 40; volume -= 10) {
    at.report = { state: 'paused', volume };
    p.changed();
    await pass(100);
  }
  assert.equal(srv.beats().length, 1);
  await pass(CHANGE_GAP_MS - 400);
  assert.equal(srv.beats().length, 2);
  assert.deepEqual(srv.beats()[1].body, { state: 'paused', volume: 50 });
  // The every-30-seconds beat goes on from the last one.
  await pass(29_999);
  assert.equal(srv.beats().length, 2);
  await pass(1);
  assert.equal(srv.beats().length, 3);
  p.close();
});

test('a change while a beat is out goes after it; none while beats go unanswered', async (t) => {
  const pass = clock(t);
  const srv = server();
  const { p, at } = player(srv);
  await p.start({ itemId: 'title-1' });
  let release!: (a: Answer) => void;
  srv.answer = (a) => (a.path.endsWith('/beat') ? new Promise<Answer>((done) => (release = done)) : undefined);
  await pass(1_000);
  p.changed();
  await pass(0);
  at.report = { state: 'paused' };
  p.changed();
  await pass(CHANGE_GAP_MS);
  assert.equal(srv.beats().length, 1);
  srv.answer = null;
  release({ status: 204 });
  await pass(CHANGE_GAP_MS);
  assert.equal(srv.beats().length, 2);
  assert.deepEqual(srv.beats()[1].body, { state: 'paused' });
  srv.answer = (a) => (a.path.endsWith('/beat') ? { status: 500 } : undefined);
  await pass(1_000);
  p.changed();
  await pass(0);
  assert.equal(srv.beats().length, 3);
  p.changed();
  await pass(BEAT_RETRY_MS - 1);
  assert.equal(srv.beats().length, 3);
  p.close();
  p.changed();
  await pass(60_000);
  assert.equal(srv.beats().length, 3);
});

test('a beat sent meanwhile says the change that was waiting for one', async (t) => {
  const pass = clock(t);
  const srv = server();
  const { p } = player(srv);
  await p.start({ itemId: 'title-1' });
  await pass(2_000);
  p.changed();
  await pass(0);
  assert.equal(srv.beats().length, 1);
  // One waits for its half second; another beat goes first.
  p.changed();
  await p.check();
  await pass(CHANGE_GAP_MS);
  assert.equal(srv.beats().length, 2);
  p.close();
});

test('loading counts as playing where the session ran out', async (t) => {
  const pass = clock(t);
  const srv = server();
  const local = memory();
  const { p, at } = player(srv, { local });
  await p.start({ itemId: 'title-1' });
  local.setItem(PLAYING_TAB_KEY, 'tab-2');
  at.report = { state: 'loading' };
  srv.answer = (a) => (a.path.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by: 'timeout' } } : undefined);
  await pass(30_000);
  assert.equal(p.isParked(), false);
  assert.deepEqual(p.state, { kind: 'open', pass: 'pass2' });
  p.close();
});

test('a parked player that is loading opens again where a request of it was refused', async (t) => {
  const pass = clock(t);
  const srv = server();
  const local = memory();
  const { p, at } = player(srv, { local });
  await p.start({ itemId: 'title-1' });
  local.setItem(PLAYING_TAB_KEY, 'tab-2');
  at.report = { state: 'paused' };
  srv.answer = (a) => (a.path.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by: 'timeout' } } : undefined);
  await pass(30_000);
  assert.equal(p.isParked(), true);
  at.report = { state: 'loading' };
  assert.equal(await p.check(), 'renewed');
  assert.deepEqual(p.state, { kind: 'open', pass: 'pass2' });
  p.close();
});

test('the beat\'s word on a video: playing or paused, the second, the height it is named by', () => {
  const v = { paused: false, ended: false, currentTime: 61.7, videoWidth: 1920, videoHeight: 800 };
  assert.deepEqual(reportOf(v), { state: 'playing', positionSec: 61, height: 1080 });
  assert.deepEqual(reportOf({ ...v, paused: true }), { state: 'paused', positionSec: 61, height: 1080 });
  assert.deepEqual(reportOf({ ...v, ended: true, currentTime: 0, videoWidth: 0, videoHeight: 0 }), { state: 'paused' });
  assert.deepEqual(reportOf(null), { state: 'paused' });
});
