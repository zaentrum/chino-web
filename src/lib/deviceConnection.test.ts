// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// The devices connection against a stand-in of chino-api's route, on clocks
// moved by hand: what it reads, when it opens again, and what it never carries
// out.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { ASK, HELLO, devicesServer, type Opened } from '../test/devicesServer.ts';
import { DeviceConnection, LONGEST_REFUSED_MS, REFUSED_MS, RETRY_MS, SILENCE_MS, STOOD_MS } from './deviceConnection.ts';
import { CONNECT_URL, eventStream, type Said } from './devices.ts';

/** What the streams and the promises still have to deliver. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done));
};

function harness(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: HELLO.arrived - 700 });
  const server = devicesServer();
  const heard: string[] = [];
  const asks: { id: string; do: string; until: number }[] = [];
  let devices: string[] = [];
  const at = { bearer: 'first' as string | undefined, steady: 5_000, shown: true, next: undefined as string | undefined, renewals: 0 };
  const connection = new DeviceConnection({
    fetch: server.fetch,
    bearer: () => at.bearer,
    renewBearer: async () => {
      at.renewals++;
      return at.next;
    },
    body: () => ({ device: { id: 'a'.repeat(32), name: 'Firefox on Linux', kind: 'computer' }, client: 'chino-web', shown: at.shown, can: ['play'] }),
    clocks: () => ({ wall: Date.now(), steady: at.steady }),
    random: () => 0,
    on: {
      hello: (ref, list) => {
        heard.push(`hello ${ref}`);
        devices = list.map((d) => d.name);
      },
      device: (d) => heard.push(`device ${d.name} ${d.connected}`),
      gone: (ref) => heard.push(`gone ${ref}`),
      ask: (ask, until) => asks.push({ id: ask.id, do: ask.do, until }),
      catalog: () => heard.push('catalog'),
      lost: () => heard.push('lost'),
      replaced: () => heard.push('replaced'),
      refused: () => heard.push('refused'),
    },
  });
  /** Time passes on both clocks. */
  const pass = async (ms: number) => {
    at.steady += ms;
    t.mock.timers.tick(ms);
    await settle();
  };
  const start = async () => {
    connection.start();
    await settle();
  };
  return { server, connection, heard, asks, at, pass, start, devices: () => devices };
}

const open = (h: ReturnType<typeof harness>): Opened => h.server.last();

test('the connection is a POST with the bearer in its header, never in its address', async (t) => {
  const h = harness(t);
  const asked: [string, RequestInit][] = [];
  const fetchSpy = h.server.fetch;
  h.server.fetch = async (url, init) => {
    asked.push([url, init!]);
    return fetchSpy(url, init);
  };
  const connection = new DeviceConnection({
    fetch: (url, init) => h.server.fetch(url, init),
    bearer: () => 'secret',
    renewBearer: async () => undefined,
    body: () => ({ device: { id: 'a'.repeat(32) } }),
    clocks: () => ({ wall: Date.now(), steady: 0 }),
    random: () => 0,
    on: { hello() {}, device() {}, gone() {}, ask() {}, catalog() {}, lost() {}, replaced() {}, refused() {} },
  });
  connection.start();
  await settle();
  assert.equal(asked[0][0], CONNECT_URL);
  assert.equal(asked[0][1].method, 'POST');
  assert.equal((asked[0][1].headers as Record<string, string>).Authorization, 'Bearer secret');
  assert.ok(!asked[0][0].includes('secret'));
  connection.stop();
});

test('hello brings the list, whatever it holds: none, one, three', async (t) => {
  const h = harness(t);
  await h.start();
  open(h).hello({ ...HELLO, devices: [] });
  await settle();
  assert.deepEqual(h.devices(), []);
  open(h).hello();
  await settle();
  assert.deepEqual(h.devices(), ['Living Room TV']);
  const tv = HELLO.devices[0];
  // Two of one name stay two, one with a title not named, one not connected,
  // one with sixty characters.
  open(h).hello({
    ...HELLO,
    devices: [
      { ...tv, playing: { ...tv.playing, title: null, itemId: null, code: null } },
      { ...tv, ref: 'd_2', connected: false },
      { ...tv, ref: 'd_3', name: 'x'.repeat(60), playing: null },
    ],
  });
  await settle();
  assert.deepEqual(h.devices(), ['Living Room TV', 'Living Room TV', 'x'.repeat(60)]);
});

test('device, gone and catalog are read, an event cut in two too', async (t) => {
  const h = harness(t);
  await h.start();
  // Nothing of the list before hello.
  open(h).event('device', HELLO.devices[0]);
  open(h).hello();
  const device = `event: device\ndata: ${JSON.stringify({ ...HELLO.devices[0], connected: false })}\n\n`;
  open(h).write(device.slice(0, 17));
  await settle();
  open(h).write(device.slice(17));
  open(h).write('event: gone\ndata: {"ref":"d_x81…"}\n\n');
  open(h).write('event: catalog\ndata: {"type":"catalog.updated"}\n\n');
  open(h).write(': ping\n\n');
  await settle();
  assert.deepEqual(h.heard, [`hello ${HELLO.ref}`, 'device Living Room TV false', 'gone d_x81…', 'catalog']);
});

test('an event the connection is cut in is never said', () => {
  const said: Said[] = [];
  const read = eventStream((s) => said.push(s));
  read('event: ask\ndata: {"id":"1"}\n');
  assert.deepEqual(said, []);
});

test('after ": replaced" it is not opened again', async (t) => {
  const h = harness(t);
  await h.start();
  open(h).hello();
  open(h).comment('replaced');
  open(h).close();
  await settle();
  await h.pass(120_000);
  assert.equal(h.server.tries, 1);
  assert.deepEqual(h.heard, [`hello ${HELLO.ref}`, 'replaced']);
});

test('14.C14: a stream that ends is opened again after 1, 2, 4 and then every 8 seconds, and only a connection that stood for a minute starts that over', async (t) => {
  const h = harness(t);
  await h.start();
  h.server.refuse = () => 'down';
  open(h).close();
  await settle();
  for (const [i, wait] of [...RETRY_MS, 8_000].entries()) {
    await h.pass(wait - 1);
    assert.equal(h.server.tries, i + 1, `before try ${i + 2}`);
    await h.pass(1);
    assert.equal(h.server.tries, i + 2, `try ${i + 2}`);
  }
  h.server.refuse = null;
  await h.pass(8_000);
  /** Greeted, standing `ms`, then closed: the next is asked `wait` later. */
  const stands = async (ms: number, wait: number) => {
    open(h).hello();
    await settle();
    await h.pass(ms / 2);
    // Heard from, so not taken for silent.
    open(h).comment('ping');
    await settle();
    await h.pass(ms - ms / 2);
    const before = h.server.tries;
    open(h).close();
    await settle();
    await h.pass(wait - 1);
    assert.equal(h.server.tries, before, `after ${ms}: not before ${wait}`);
    await h.pass(1);
    assert.equal(h.server.tries, before + 1, `after ${ms}: ${wait}`);
  };
  // Greeted and closed at once: the pause stays.
  await stands(0, 8_000);
  await stands(STOOD_MS - 2, 8_000);
  await stands(STOOD_MS, RETRY_MS[0]);
  await stands(0, RETRY_MS[1]);
});

test('45 seconds without a word and it is opened again; a comment is a word', async (t) => {
  const h = harness(t);
  await h.start();
  open(h).hello();
  await settle();
  await h.pass(SILENCE_MS - 1);
  open(h).comment('ping');
  await settle();
  await h.pass(SILENCE_MS - 1);
  assert.ok(!h.heard.includes('lost'));
  assert.equal(h.server.opened[0].over, false);
  await h.pass(1);
  assert.equal(h.heard.at(-1), 'lost');
  assert.equal(h.server.opened[0].over, true);
  await h.pass(RETRY_MS[0]);
  assert.equal(h.server.tries, 2);
});

test('a request no server answers is given up after 45 seconds', async (t) => {
  const h = harness(t);
  h.server.refuse = () => 'never';
  await h.start();
  await h.pass(SILENCE_MS);
  await h.pass(RETRY_MS[0]);
  assert.equal(h.server.tries, 2);
});

test('a refused bearer is tried again, and a renewed one at once', async (t) => {
  const h = harness(t);
  h.server.refuse = () => ({ status: 401 });
  await h.start();
  assert.equal(h.server.tries, 1);
  h.server.refuse = null;
  h.at.bearer = 'second';
  h.connection.renew();
  await settle();
  assert.equal(h.server.tries, 2);
  assert.equal(open(h).authorization, 'Bearer second');
});

test('a renewed sign-in opens the next connection with it, and nothing counts as missed', async (t) => {
  const h = harness(t);
  await h.start();
  open(h).hello();
  await settle();
  h.at.bearer = 'second';
  h.connection.renew(true);
  await settle();
  assert.equal(h.server.opened.length, 2);
  assert.equal(h.server.opened[0].over, true);
  assert.equal(open(h).authorization, 'Bearer second');
  assert.ok(!h.heard.includes('lost'));
  assert.ok(!h.heard.includes('replaced'));
});

test('14.C14: any other connection opened anew counts as lost, and a renewed sign-in on a quiet stream does', async (t) => {
  const h = harness(t);
  const lost = () => h.heard.filter((said) => said === 'lost').length;
  await h.start();
  open(h).hello();
  await settle();
  // The network is back, or this device says something else of itself.
  h.connection.renew();
  await settle();
  assert.equal(lost(), 1);
  open(h).hello();
  await settle();
  // Heard from 25 seconds ago, as the server speaks every 20: alive.
  await h.pass(25_000);
  h.connection.renew(true);
  await settle();
  assert.equal(lost(), 1);
  open(h).hello();
  await settle();
  // Longer ago: it may be dead without anybody knowing yet.
  await h.pass(25_001);
  h.connection.renew(true);
  await settle();
  assert.equal(lost(), 2);
  // And one that was never greeted has told nothing.
  h.connection.renew(true);
  await settle();
  assert.equal(lost(), 3);
});

test('14.C14: a refused connection waits what Retry-After says, at most five minutes, and a minute where it says nothing', async (t) => {
  const cases: [number, string | undefined, number][] = [
    [429, undefined, REFUSED_MS],
    [503, '20', 20_000],
    [503, '3600', LONGEST_REFUSED_MS],
    [503, 'Wed, 21 Oct 2026 07:28:00 GMT', REFUSED_MS],
    // 0 says nothing.
    [503, '0', REFUSED_MS],
    [404, undefined, REFUSED_MS],
    [403, undefined, REFUSED_MS],
    [500, undefined, REFUSED_MS],
  ];
  for (const [status, after, wait] of cases) {
    const h = harness(t);
    h.server.refuse = () => ({ status, ...(after ? { headers: { 'Retry-After': after } } : {}) });
    await h.start();
    assert.deepEqual(h.heard, ['lost', 'refused'], `${status} ${after}`);
    // A renewed sign-in, or the browser back online, doesn't cut it short.
    h.connection.renew();
    await settle();
    await h.pass(wait - 1);
    assert.equal(h.server.tries, 1, `${status} ${after}`);
    await h.pass(1);
    assert.equal(h.server.tries, 2, `${status} ${after}`);
    h.connection.stop();
    t.mock.timers.reset();
  }
});

test('14.C14: a 401 gets a new bearer and one more try at once, then the minute', async (t) => {
  const h = harness(t);
  h.server.refuse = () => ({ status: 401 });
  h.at.next = 'renewed';
  await h.start();
  assert.equal(h.at.renewals, 1);
  assert.equal(h.server.tries, 2);
  assert.deepEqual(h.heard, ['lost', 'refused']);
  await h.pass(REFUSED_MS - 1);
  assert.equal(h.server.tries, 2);
  h.server.refuse = null;
  await h.pass(1);
  assert.equal(h.server.tries, 3);
  // Taken: the next 401 gets a new one again.
  open(h).hello();
  await settle();
  h.server.refuse = () => ({ status: 401 });
  open(h).close();
  await settle();
  await h.pass(RETRY_MS[0]);
  assert.equal(h.at.renewals, 2);
});

test('a deleted account ends it: the app signs it out', async (t) => {
  const h = harness(t);
  h.server.refuse = () => ({ status: 401, body: { error: 'account_deleted' } });
  await h.start();
  await h.pass(10 * REFUSED_MS);
  assert.equal(h.server.tries, 1);
  assert.equal(h.at.renewals, 0);
});

test('an ask that still holds is passed on; a late one is left, alone and behind hello', async (t) => {
  const h = harness(t);
  await h.start();
  // The request went 700 ms before the server's `arrived`: its clock counts
  // 700 ms ahead, so until is 700 ms sooner here.
  open(h).hello();
  open(h).event('ask', ASK);
  await settle();
  assert.deepEqual(h.asks, [{ id: '…', do: 'seek', until: ASK.until - 700 }]);
  // Held still: read 30 seconds later, alone.
  await h.pass(30_000);
  open(h).event('ask', { ...ASK, id: 'old' });
  await settle();
  assert.equal(h.asks.length, 1);
  // And behind a hello of a stalled connection, all at once.
  h.connection.stop();
  await h.start();
  t.mock.timers.setTime(Date.now() + 30_000);
  h.at.steady += 30_000;
  open(h).hello({ ...HELLO, arrived: Date.now() - 30_000 });
  open(h).event('ask', { ...ASK, id: 'older', until: Date.now() - 30_000 + 3_000 });
  await settle();
  assert.equal(h.asks.length, 1);
  // One that names no until holds for nothing.
  open(h).event('ask', { id: 'none', do: 'pause', from: null });
  await settle();
  assert.equal(h.asks.length, 1);
});

test('where the clock was set meanwhile, an ask is left and the connection opened anew', async (t) => {
  for (const by of [-3_600_000, 5_000]) {
    const h = harness(t);
    await h.start();
    open(h).hello();
    await settle();
    // The wall clock jumps; the steady one goes on as it did.
    t.mock.timers.setTime(Date.now() + by);
    open(h).event('ask', { ...ASK, until: Date.now() + 3_000 });
    await settle();
    assert.deepEqual(h.asks, [], `set by ${by}`);
    assert.equal(h.server.opened.length, 2, `set by ${by}`);
    assert.equal(h.server.opened[0].over, true);
    // What was said meanwhile may not have been heard.
    assert.ok(h.heard.includes('lost'), `set by ${by}`);
    h.connection.stop();
    t.mock.timers.reset();
  }
});

test('what an earlier connection says is not heard', async (t) => {
  const h = harness(t);
  await h.start();
  const first = open(h);
  h.connection.stop();
  first.hello();
  await settle();
  assert.deepEqual(h.heard, []);
});
