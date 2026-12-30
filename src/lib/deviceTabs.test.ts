// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// One browser's tabs sharing the device's one connection: each tab the real
// DeviceTabs over the real DeviceConnection, a channel between them as a
// BroadcastChannel delivers, and a stand-in of chino-api that gives the place
// to the connection that came last.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { HELLO, devicesServer } from '../test/devicesServer.ts';
import { DeviceConnection } from './deviceConnection.ts';
import {
  DORMANT_MS,
  DeviceTabs,
  LOST_MS,
  OFFER_MS,
  PING_MS,
  type Answer,
  type Channel,
  type DeviceState,
  type ScreenPlayer,
  type TabsDeps,
  STARTING_SLACK_MS,
} from './deviceTabs.ts';
import type { Ask } from './devices.ts';

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done));
};

/** A channel between tabs: every other one hears, a moment later. */
function bus() {
  const hearing = new Map<object, (m: unknown) => void>();
  /** What reaches a tab late: the kind of message, and by how long. */
  const late = new Map<object, { kind: string; ms: number }>();
  return {
    channel(): Channel & { cut(): void; slow(kind: string, ms: number): void } {
      const self = {};
      let cut = false;
      return {
        post: (m) => {
          if (cut) return;
          const sent = JSON.stringify(m);
          for (const [other, hear] of hearing) {
            if (other === self) continue;
            const deliver = () => hearing.get(other) === hear && hear(JSON.parse(sent));
            const slow = late.get(other);
            if (slow && slow.kind === (m as { t: string }).t) setTimeout(deliver, slow.ms);
            else queueMicrotask(deliver);
          }
        },
        slow: (kind: string, ms: number) => void late.set(self, { kind, ms }),
        listen: (hear) => {
          hearing.set(self, hear);
          return () => hearing.delete(self);
        },
        /** The tab is gone without a word: a crash. */
        cut: () => {
          cut = true;
          hearing.delete(self);
        },
      };
    },
  };
}

interface Tab {
  tabs: DeviceTabs;
  channel: ReturnType<ReturnType<typeof bus>['channel']>;
  state: () => DeviceState;
  catalogs: () => number;
  refused: () => boolean;
  /** A player on the page, playing or not; not `real`, one that says why it
   *  has none. */
  player: (playing: boolean, since?: number, real?: boolean) => void;
  obeyed: () => string[];
  answered: () => [string, Answer][];
  crash: () => void;
}

function world(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: HELLO.arrived });
  const server = devicesServer();
  const channels = bus();
  let steady = 1_000;
  const clocks = () => ({ wall: Date.now(), steady });
  const pass = async (ms: number) => {
    // In steps, as timers and messages take turns in a browser.
    for (let left = ms; left > 0; left -= 50) {
      const step = Math.min(50, left);
      steady += step;
      t.mock.timers.tick(step);
      await settle();
    }
  };
  let count = 0;
  /** The tab that opened a play session last, as localStorage keeps it. */
  let mark: string | null = null;
  const tab = async (
    o: { account?: string; visible?: boolean; channel?: boolean; start?: TabsDeps['start']; leaving?: () => boolean } = {},
  ): Promise<Tab> => {
    const n = ++count;
    const channel = channels.channel();
    let state: DeviceState = { ref: null, devices: [] };
    let catalogs = 0;
    let refused = false;
    let player: ScreenPlayer | null = null;
    const obeyed: string[] = [];
    const answered: [string, Answer][] = [];
    let connection: DeviceConnection | null = null;
    const tabs = new DeviceTabs({
      channel: o.channel === false ? null : channel,
      account: o.account ?? 'anna',
      tab: `tab-${n}`,
      connection: (on) =>
        (connection = new DeviceConnection({
          fetch: server.fetch,
          bearer: () => `bearer-${n}`,
          renewBearer: async () => undefined,
          body: () => ({ device: { id: 'a'.repeat(32), name: 'Firefox on Linux', kind: 'computer' }, shown: true, can: [] }),
          clocks,
          random: () => 0,
          on,
        })),
      player: () => player,
      start: o.start,
      leaving: o.leaving,
      marked: () => mark,
      answer: (id, a) => answered.push([id, a]),
      clocks,
      random: () => 0.5,
      state: (s) => (state = s),
      catalog: () => catalogs++,
      refused: (is) => (refused = is),
    });
    const it: Tab = {
      tabs,
      channel,
      state: () => state,
      catalogs: () => catalogs,
      refused: () => refused,
      player: (playing, since = Date.now(), real = true) => {
        player = {
          real,
          playing: () => playing,
          since: () => since,
          obey: async (ask: Ask) => {
            obeyed.push(ask.do);
            return { answer: { done: true, state: playing ? 'playing' : 'paused' } };
          },
        };
        tabs.playing(playing);
      },
      obeyed: () => obeyed,
      answered: () => answered,
      crash: () => {
        channel.cut();
        connection!.stop();
      },
    };
    tabs.seen(o.visible ?? true);
    await pass(500);
    return it;
  };
  /** The server's hello to whoever holds the place. */
  const hello = async (data: unknown = HELLO) => {
    server.last().hello(data);
    await settle();
  };
  const ask = async (id: string, act: string) => {
    server.last().event('ask', { id, do: act, from: "Alex's phone", until: Date.now() + 3_000 });
    await settle();
    await pass(OFFER_MS + 50);
  };
  const names = (x: Tab) => x.state().devices.map((d) => d.name);
  /** The tab that opened a play session last: the n-th one made. */
  const opened = (n: number | null) => (mark = n === null ? null : `tab-${n}`);
  return { server, tab, pass, hello, ask, names, opened, channels };
}

test('two tabs with nothing playing keep one connection, and both know the list and hear the catalog', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  assert.equal(w.server.opened.length, 1);
  assert.equal(a.tabs.role, 'holder');
  assert.equal(b.tabs.role, 'follower');
  assert.deepEqual(w.names(a), ['Living Room TV']);
  assert.deepEqual(w.names(b), ['Living Room TV']);
  w.server.last().event('catalog', {});
  await w.pass(50);
  assert.deepEqual([a.catalogs(), b.catalogs()], [1, 1]);
  // A change of the list reaches the other too.
  w.server.last().event('gone', { ref: 'd_x81…' });
  await w.pass(50);
  assert.deepEqual(w.names(b), []);
});

test('a title plays in one tab and another is in front: an ask is done once, by the player, which answers it', async (t) => {
  const w = world(t);
  const player = await w.tab();
  await w.hello();
  player.player(true);
  player.tabs.seen(false);
  const front = await w.tab();
  assert.equal(w.server.opened.length, 1);
  await w.ask('1', 'pause');
  assert.deepEqual(player.obeyed(), ['pause']);
  assert.deepEqual(player.answered(), [['1', { done: true, state: 'playing' }]]);
  assert.deepEqual(front.answered(), []);
  // The other holds the connection: the ask is passed on to the player's tab.
  player.tabs.leave();
  await w.pass(500);
  await w.hello();
  player.tabs.seen(false);
  player.player(true);
  await w.pass(3_000);
  assert.equal(front.tabs.role, 'holder');
  assert.equal(player.tabs.role, 'follower');
  await w.ask('2', 'play');
  assert.deepEqual(player.obeyed(), ['pause', 'play']);
  assert.deepEqual(front.obeyed(), []);
  assert.deepEqual(player.answered().map((x) => x[0]), ['1', '2']);
  assert.deepEqual(front.answered(), []);
});

test('the holder closes while another tab is in front: that one connects at once', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  a.tabs.leave();
  await w.pass(200);
  assert.equal(w.server.opened.length, 2);
  assert.equal(b.tabs.role, 'holder');
  await w.hello();
  assert.deepEqual(w.names(b), ['Living Room TV']);
  // A clean hand-over: nothing counts as missed.
  assert.equal(b.catalogs(), 0);
});

test('the holder is gone without a word while another tab plays: that one connects within seconds and takes the asks', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab({ visible: false });
  b.player(true);
  await w.pass(500);
  assert.equal(b.tabs.role, 'follower');
  a.crash();
  await w.pass(3 * PING_MS);
  assert.equal(b.tabs.role, 'holder');
  await w.hello();
  // It may have missed the catalog meanwhile.
  assert.equal(b.catalogs(), 1);
  await w.ask('1', 'pause');
  assert.deepEqual(b.obeyed(), ['pause']);
});

test('a holder whose tab is slowed, answering still, keeps the connection', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  await w.pass(30_000);
  assert.equal(a.tabs.role, 'holder');
  assert.equal(b.tabs.role, 'follower');
  assert.equal(w.server.opened.length, 1);
});

test('the holder lets go a minute after it went behind with nothing playing; the tab in front connects', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  a.tabs.seen(false);
  await w.pass(DORMANT_MS - 100);
  assert.equal(a.tabs.role, 'holder');
  await w.pass(400);
  assert.equal(a.tabs.role, 'out');
  assert.equal(b.tabs.role, 'holder');
  assert.equal(w.server.live().length, 1);
  assert.deepEqual(w.names(a), []);
  // In front again: up to date at once, from the holder, with no connection
  // of its own.
  await w.hello();
  a.tabs.seen(true);
  await w.pass(100);
  assert.deepEqual(w.names(a), ['Living Room TV']);
  assert.equal(a.tabs.role, 'follower');
  assert.equal(w.server.live().length, 1);
});

test('one tab behind others with nothing playing lets the connection go after a minute, and takes it again in front', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  a.tabs.seen(false);
  await w.pass(DORMANT_MS + 100);
  assert.equal(w.server.live().length, 0);
  a.tabs.seen(true);
  await w.pass(500);
  assert.equal(w.server.live().length, 1);
  await w.hello();
  // Back after letting go: what it shows may be old.
  assert.equal(a.catalogs(), 1);
});

test('a title that plays keeps the connection however long the tab is behind', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  a.player(true);
  a.tabs.seen(false);
  await w.pass(3 * DORMANT_MS);
  assert.equal(a.tabs.role, 'holder');
});

test('a tab opened behind others connects only once it is in front', async (t) => {
  const w = world(t);
  const a = await w.tab({ visible: false });
  assert.equal(w.server.tries, 0);
  a.tabs.seen(true);
  await w.pass(500);
  assert.equal(w.server.tries, 1);
});

test('replaced by one the tab does not hear, it leaves the place until it is brought to front', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  // Another browser with this installation's id.
  w.server.last().comment('replaced');
  w.server.last().close();
  await w.pass(10 * PING_MS);
  assert.equal(a.tabs.role, 'outbid');
  assert.equal(w.server.tries, 1);
  assert.deepEqual(w.names(a), []);
  a.tabs.seen(false);
  a.tabs.seen(true);
  await w.pass(500);
  assert.equal(w.server.tries, 2);
});

test('14.C14: after ": replaced" a tab looked at anew connects again, at once too; one behind others does not', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  w.server.last().comment('replaced');
  w.server.last().close();
  await w.pass(100);
  // In front all along is not looked at anew.
  a.tabs.seen(true);
  await w.pass(500);
  assert.equal(w.server.tries, 1);
  // Behind others it stays out, playing or not.
  a.tabs.seen(false);
  a.player(true);
  await w.pass(10 * PING_MS);
  assert.equal(w.server.tries, 1);
  // Looked at anew, before or after it gave up hearing a holder.
  a.tabs.seen(true);
  await w.pass(500);
  assert.equal(w.server.tries, 2);
  await w.hello();
  w.server.last().comment('replaced');
  w.server.last().close();
  await w.pass(100);
  a.tabs.seen(false);
  a.tabs.seen(true);
  await w.pass(500);
  assert.equal(w.server.tries, 3);
});

test('14.C14: while the server refuses the connection every tab knows it, and that it is taken again', async (t) => {
  const w = world(t);
  w.server.refuse = () => ({ status: 404 });
  const a = await w.tab();
  const b = await w.tab();
  assert.deepEqual([a.refused(), b.refused()], [true, true]);
  w.server.refuse = null;
  await w.pass(60_000);
  await w.hello();
  await w.pass(50);
  assert.deepEqual([a.refused(), b.refused()], [false, false]);
  assert.deepEqual(w.names(b), ['Living Room TV']);
  // Refused later, with both tabs there already: both hear of it.
  w.server.refuse = () => ({ status: 404 });
  w.server.last().close();
  await w.pass(2_000);
  assert.deepEqual([a.refused(), b.refused()], [true, true]);
});

test('replaced by a tab it hears, it follows it', async (t) => {
  const w = world(t);
  const a = await w.tab({ channel: true });
  await w.hello();
  // Two tabs that asked at the same moment: the server keeps the later one.
  const b = await w.tab();
  assert.equal(b.tabs.role, 'follower');
  (a.channel as { post(m: unknown): void }).post({ t: 'bye', missed: false, account: 'anna' });
  await w.pass(400);
  await w.hello();
  assert.equal(b.tabs.role, 'holder');
  assert.equal(a.tabs.role, 'follower');
  await w.pass(10 * PING_MS);
  assert.equal(w.server.tries, 2);
});

test('with no channel every tab is for itself: the one replaced stays out', async (t) => {
  const w = world(t);
  const a = await w.tab({ channel: false });
  await w.hello();
  const b = await w.tab({ channel: false });
  await w.pass(10 * PING_MS);
  assert.equal(b.tabs.role, 'holder');
  assert.equal(a.tabs.role, 'outbid');
  assert.equal(w.server.tries, 2);
});

test('another account in a tab: nothing of the account before is shown or done', async (t) => {
  const w = world(t);
  const anna = await w.tab({ account: 'anna' });
  await w.hello();
  const ben = await w.tab({ account: 'ben' });
  // Ben's tab hears nothing of Anna's, and connects with its own sign-in.
  assert.deepEqual(w.names(ben), []);
  assert.equal(ben.tabs.role, 'holder');
  ben.player(true);
  anna.tabs.end();
  await w.pass(500);
  assert.equal(ben.catalogs(), 0);
  assert.equal(anna.tabs.role, 'out');
});

test('the list goes 10 seconds after the server stops answering, and comes back by itself', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  w.server.refuse = () => 'down';
  w.server.last().close();
  await w.pass(LOST_MS - 500);
  assert.deepEqual(w.names(b), ['Living Room TV']);
  await w.pass(1_000);
  assert.deepEqual(w.names(a), []);
  assert.deepEqual(w.names(b), []);
  w.server.refuse = null;
  await w.pass(10_000);
  await w.hello();
  assert.deepEqual(w.names(b), ['Living Room TV']);
  // Missed meanwhile, both tabs.
  assert.deepEqual([a.catalogs(), b.catalogs()], [1, 1]);
});

test('with no player anywhere an ask is answered not_now, once', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  await w.ask('1', 'pause');
  assert.deepEqual(a.answered(), [['1', { done: false, reason: 'not_now' }]]);
  assert.deepEqual(b.answered(), []);
});

test('asks are done one after the other, and a late one is not done', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const order: string[] = [];
  let release!: () => void;
  const slow = new Promise<void>((done) => (release = done));
  const player: ScreenPlayer = {
    real: true,
    playing: () => true,
    since: () => 0,
    obey: async (ask) => {
      order.push(`start ${ask.id}`);
      if (ask.id === '1') await slow;
      order.push(`end ${ask.id}`);
      return { answer: { done: true } };
    },
  };
  (a.tabs as unknown as { d: { player: () => ScreenPlayer } }).d.player = () => player;
  await w.ask('1', 'pause');
  await w.ask('2', 'play');
  assert.deepEqual(order, ['start 1']);
  release();
  await w.pass(100);
  assert.deepEqual(order, ['start 1', 'end 1', 'start 2', 'end 2']);
  // One that waits behind a slow one past its time is left.
  let free!: () => void;
  player.obey = async (ask) => {
    order.push(ask.id);
    if (ask.id === '3') await new Promise<void>((done) => (free = done));
    return { answer: { done: true } };
  };
  await w.ask('3', 'pause');
  await w.ask('4', 'play');
  await w.pass(4_000);
  free();
  await w.pass(100);
  assert.ok(!order.includes('4'));
});

test('after the holder leaves, the tab that plays connects before the one in front', async (t) => {
  const w = world(t);
  const holder = await w.tab();
  await w.hello();
  const front = await w.tab();
  const playing = await w.tab({ visible: false });
  playing.player(true);
  await w.pass(500);
  holder.tabs.leave();
  // At once, not after the pause a tab in front waits.
  await settle();
  await w.pass(10);
  assert.equal(playing.tabs.role, 'holder');
  await w.pass(500);
  assert.equal(front.tabs.role, 'follower');
});

test('of two paused players the one that played later takes an ask', async (t) => {
  const w = world(t);
  await w.tab();
  await w.hello();
  const earlier = await w.tab();
  earlier.player(false, 1_000);
  const later = await w.tab();
  later.player(false, 2_000);
  await w.ask('1', 'play');
  assert.deepEqual([earlier.obeyed(), later.obeyed()], [[], ['play']]);
});

test('the catalog the holder missed is read by the tab that takes over', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  // The holder's connection is cut, and its page goes before it is back.
  w.server.last().close();
  await w.pass(100);
  a.tabs.leave();
  await w.pass(500);
  await w.hello();
  await w.pass(50);
  assert.equal(b.catalogs(), 1);
});

test('a tab that has ended answers nothing, also an ask it was doing', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  let done!: () => void;
  a.player(true);
  const slow: ScreenPlayer = {
    real: true,
    playing: () => true,
    since: () => 0,
    obey: () => new Promise((obeyed) => (done = () => obeyed({ answer: { done: true } }))),
  };
  (a.tabs as unknown as { d: { player: () => ScreenPlayer } }).d.player = () => slow;
  await w.ask('1', 'pause');
  a.tabs.end();
  done();
  await w.pass(100);
  assert.deepEqual(a.answered(), []);
});

test('14.C14: an ask goes to the tab that opened a session last, also while another plays', async (t) => {
  const w = world(t);
  // The first plays and holds the connection; the second, opened later, was
  // paused by hand: its title is the one the other devices show.
  const first = await w.tab();
  await w.hello();
  first.player(true);
  const second = await w.tab();
  second.player(false);
  w.opened(2);
  await w.ask('1', 'pause');
  await w.ask('2', 'play');
  assert.deepEqual(second.obeyed(), ['pause', 'play']);
  assert.deepEqual(first.obeyed(), []);
  // The holder itself opened last: it does it at once.
  w.opened(1);
  w.server.last().event('ask', { id: '3', do: 'pause', from: "Alex's phone", until: Date.now() + 3_000 });
  await w.pass(50);
  assert.deepEqual(first.obeyed(), ['pause']);
});

test('14.C14: the tab that opened last is waited for up to a second before anybody else gets the ask', async (t) => {
  const w = world(t);
  const first = await w.tab();
  await w.hello();
  first.player(true);
  const second = await w.tab();
  second.player(false);
  w.opened(2);
  // Its offer comes 600 ms late.
  second.channel.slow('offer?', 600);
  await w.ask('1', 'pause');
  await w.pass(300);
  assert.deepEqual([first.obeyed(), second.obeyed()], [[], []]);
  await w.pass(200);
  assert.deepEqual([first.obeyed(), second.obeyed()], [[], ['pause']]);
  // A tab that is gone: after a second the one that plays does it.
  w.opened(9);
  await w.ask('2', 'play');
  await w.pass(700);
  assert.deepEqual(first.obeyed(), []);
  await w.pass(200);
  assert.deepEqual(first.obeyed(), ['play']);
  assert.deepEqual(second.obeyed(), ['pause']);
});

test('14.C14: the tab that opened last with no title in its player does not come before one that has it', async (t) => {
  const w = world(t);
  const first = await w.tab();
  await w.hello();
  first.player(true);
  const second = await w.tab();
  // Its opening was refused: its page says why it has no player.
  second.player(false, undefined, false);
  w.opened(2);
  await w.ask('1', 'pause');
  assert.deepEqual([first.obeyed(), second.obeyed()], [['pause'], []]);
  // And the holder that has none leaves it to the tab that has.
  first.player(false, undefined, false);
  w.opened(1);
  second.player(true);
  await w.ask('2', 'play');
  assert.deepEqual([first.obeyed(), second.obeyed()], [['pause'], ['play']]);
});

test("14.C18: what a page shown again knew runs out no more once the holder has spoken", async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  b.tabs.leave();
  await w.pass(1_000);
  b.tabs.back();
  b.tabs.seen(true);
  await w.pass(LOST_MS);
  // Long after: the holder goes, and this tab takes over with what it knows.
  a.tabs.leave();
  await w.pass(500);
  assert.deepEqual(w.names(b), ['Living Room TV']);
});

/** A page that went as the holder lost its connection, and is shown again
 *  once the holder has dropped its own list: it follows a tab that has nothing
 *  to say of the devices. */
async function shownAgainBesideALostHolder(t: TestContext) {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  w.server.refuse = () => 'down';
  w.server.last().close();
  await settle();
  await w.pass(8_000);
  b.tabs.leave();
  await w.pass(2_500);
  assert.deepEqual(w.names(a), []);
  b.tabs.back();
  b.tabs.seen(true);
  await w.pass(1_000);
  assert.deepEqual(w.names(b), ['Living Room TV']);
  return { w, a, b };
}

test('14.C18: a page shown again that follows a tab without a connection drops its old list in time', async (t) => {
  const { w, b } = await shownAgainBesideALostHolder(t);
  // Ten seconds after it went, and no later.
  await w.pass(6_400);
  assert.deepEqual(w.names(b), ['Living Room TV']);
  await w.pass(200);
  assert.deepEqual(w.names(b), []);
});

test("14.C18: and keeps what the holder says once it is heard again", async (t) => {
  const { w, b } = await shownAgainBesideALostHolder(t);
  w.server.refuse = null;
  await w.pass(5_000);
  await w.hello();
  await w.pass(LOST_MS * 2);
  assert.deepEqual(w.names(b), ['Living Room TV']);
});

/** A tab that takes starts: what it was asked, and the call that ends one. */
function starter() {
  const started: string[] = [];
  let finish: (a: Answer | null) => void = () => {};
  let aborted = false;
  const start: NonNullable<TabsDeps['start']> = (ask, _holds, _until, signal) => {
    started.push(ask.id);
    return new Promise((done) => {
      finish = done;
      signal.addEventListener('abort', () => {
        aborted = true;
        done({ done: false, reason: 'not_now' });
      });
    });
  };
  return { start, started, end: (a: Answer | null) => finish(a), aborted: () => aborted };
}

test('14.C24: a start goes to the tab that opened a session last while it has a title, else to the tab in front last', async (t) => {
  const w = world(t);
  const [one, two, three] = [starter(), starter(), starter()];
  const a = await w.tab({ start: one.start });
  await w.hello();
  const b = await w.tab({ start: two.start, visible: false });
  const c = await w.tab({ start: three.start, visible: false });
  const counts = () => [one.started.length, two.started.length, three.started.length];
  // Only the first has been in front, and it holds the connection.
  await w.ask('1', 'start');
  assert.deepEqual(counts(), [1, 0, 0]);
  one.end({ done: true });
  await w.pass(100);
  // The second comes to the front: it takes the next, with no player at all.
  a.tabs.seen(false);
  b.tabs.seen(true);
  await w.pass(100);
  await w.ask('2', 'start');
  assert.deepEqual(counts(), [1, 1, 0]);
  two.end({ done: true });
  await w.pass(100);
  // The third has a title and opened a session last, behind the others.
  c.player(false);
  w.opened(3);
  await w.ask('3', 'start');
  assert.deepEqual(counts(), [1, 1, 1]);
  three.end({ done: true });
  await w.pass(100);
  // Its title gone, the one in front takes it again.
  c.player(false, undefined, false);
  await w.ask('4', 'start');
  assert.deepEqual(counts(), [1, 2, 1]);
  two.end({ done: true, state: 'playing', positionSec: 4 });
  await w.pass(100);
  assert.deepEqual(b.answered().at(-1), ['4', { done: true, state: 'playing', positionSec: 4 }]);
});

test('14.C24: a tab just being left takes no start, and one that was read too late answers nothing', async (t) => {
  const w = world(t);
  const one = starter();
  let leaving = true;
  const a = await w.tab({ start: one.start, leaving: () => leaving });
  await w.hello();
  await w.ask('1', 'start');
  assert.deepEqual(one.started, []);
  assert.deepEqual(a.answered(), [['1', { done: false, reason: 'not_now' }]]);
  leaving = false;
  await w.ask('2', 'start');
  one.end(null);
  await w.pass(100);
  assert.equal(a.answered().length, 1);
  // And the next is taken as any.
  await w.ask('3', 'start');
  assert.deepEqual(one.started, ['2', '3']);
});

test('14.C24: while a start is under way every ask is not_now but stop, which ends it - also through another tab', async (t) => {
  const w = world(t);
  const [holding, playing] = [starter(), starter()];
  const a = await w.tab({ start: holding.start });
  await w.hello();
  const b = await w.tab({ start: playing.start });
  b.player(true);
  w.opened(2);
  await w.ask('1', 'start');
  assert.deepEqual([holding.started, playing.started], [[], ['1']]);
  // The session it opens is marked for another tab: the ask still goes where the start is.
  w.opened(1);
  a.player(true);
  await w.ask('2', 'pause');
  await w.ask('3', 'start');
  assert.deepEqual([a.obeyed(), b.obeyed()], [[], []]);
  assert.deepEqual(b.answered(), [
    ['2', { done: false, reason: 'not_now' }],
    ['3', { done: false, reason: 'not_now' }],
  ]);
  assert.deepEqual(playing.started, ['1']);
  await w.ask('4', 'stop');
  assert.equal(playing.aborted(), true);
  assert.deepEqual(b.answered().slice(2), [
    ['4', { done: true }],
    ['1', { done: false, reason: 'not_now' }],
  ]);
  // Over: asks go where they went before.
  await w.ask('5', 'pause');
  assert.deepEqual(a.obeyed(), ['pause']);
});

test('14.C24: a start that never ends holds the other asks no longer than its time and a take', async (t) => {
  const w = world(t);
  const gone = starter();
  const a = await w.tab();
  await w.hello();
  const b = await w.tab({ start: gone.start });
  b.player(true);
  w.opened(2);
  await w.ask('1', 'start');
  // Its tab says nothing of it ever again.
  a.player(true);
  w.opened(1);
  await w.ask('2', 'pause');
  assert.deepEqual(a.obeyed(), []);
  await w.pass(3_000 + STARTING_SLACK_MS);
  await w.ask('3', 'pause');
  assert.deepEqual(a.obeyed(), ['pause']);
});

test('14.C14: a connection opened anew has every tab read the catalog again, a renewed sign-in on an open one does not', async (t) => {
  const w = world(t);
  const a = await w.tab();
  await w.hello();
  const b = await w.tab();
  a.tabs.renew(true);
  await w.pass(50);
  await w.hello();
  await w.pass(50);
  assert.deepEqual([a.catalogs(), b.catalogs()], [0, 0]);
  // "online": what happened while the network was away was not heard.
  a.tabs.renew();
  await w.pass(50);
  await w.hello();
  await w.pass(50);
  assert.deepEqual([a.catalogs(), b.catalogs()], [1, 1]);
});

test('14.C24: the tab a start runs on goes away: the asks after it go to the tab that plays', async (t) => {
  const w = world(t);
  const holder = await w.tab();
  await w.hello();
  holder.player(true);
  const other = await w.tab({ start: () => new Promise(() => {}), visible: false });
  other.player(false);
  w.opened(2);
  await w.ask('1', 'start');
  // Closed or reloaded in the middle: the page says bye and is gone.
  other.tabs.leave();
  other.channel.cut();
  w.opened(1);
  await w.pass(100);
  await w.ask('2', 'pause');
  assert.deepEqual(holder.obeyed(), ['pause']);
});
