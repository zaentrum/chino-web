// What the full controls ask of another device, and in what order
// (lib/deviceRemote.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { newLane } from './deviceLane.ts';
import { Remote, STEPS_WAITING, VOLUME_MS, type AskBody, type Control, type Pressed, type Reply } from './deviceRemote.ts';

/** A device that answers when the test says so, and a clock the test moves;
 *  `lane` for two that ask one device. */
function device(lane = newLane()) {
  const sent: { ask: AskBody; at: number; answer(reply?: Partial<Reply>): Promise<void> }[] = [];
  const answered: { control: Control; reply: Reply }[] = [];
  const timers: { at: number; run(): void }[] = [];
  const hearers = new Set<() => void>();
  const d = {
    item: 'item-1' as string | null,
    state: 'playing',
    muted: false,
    connected: true,
    hearers,
    /** A word of the device. */
    say(word: Partial<{ item: string | null; state: string; muted: boolean; connected: boolean }>) {
      Object.assign(d, word);
      for (const hear of [...hearers]) hear();
    },
    now: 10_000,
    sent,
    answered,
    bodies: () => sent.map((s) => s.ask),
    /** The clock goes on, and the timers due run. */
    async pass(ms: number) {
      d.now += ms;
      for (const t of [...timers]) {
        if (t.at > d.now || !timers.includes(t)) continue;
        timers.splice(timers.indexOf(t), 1);
        t.run();
      }
      await turn();
    },
    remote: null as unknown as Remote,
  };
  d.remote = new Remote({
    send: (ask) =>
      new Promise<Reply>((done) => {
        sent.push({
          ask,
          at: d.now,
          answer: async (reply) => {
            done({ outcome: 'done', ...reply });
            await turn();
          },
        });
      }),
    device: () => ({ title: d.item ?? undefined, state: d.state, muted: d.muted, connected: d.connected }),
    listen: (hear) => {
      hearers.add(hear);
      return () => void hearers.delete(hear);
    },
    lane,
    now: () => d.now,
    after: (ms, run) => {
      const timer = { at: d.now + ms, run };
      timers.push(timer);
      return () => void (timers.includes(timer) && timers.splice(timers.indexOf(timer), 1));
    },
    answered: (pressed, reply) => answered.push({ control: pressed.control, reply }),
    changed: () => {},
  });
  return d;
}
const turn = () => new Promise<void>((done) => setImmediate(done));

const forward: Pressed = { control: 'forward', ask: { do: 'forward' }, itemId: 'item-1' };
const back: Pressed = { control: 'back', ask: { do: 'back' }, itemId: 'item-1' };
const pause: Pressed = { control: 'toggle', ask: { do: 'pause' } };
const level = (to: number): Pressed => ({ control: 'volume', ask: { do: 'volume', level: to } });
const seek = (to: number): Pressed => ({ control: 'seek', ask: { do: 'seek', positionSec: to }, itemId: 'item-1' });
const play: Pressed = { control: 'toggle', ask: { do: 'play' } };
const mute = (muted = true): Pressed => ({ control: 'mute', ask: { do: 'volume', muted } });
const stop: Pressed = { control: 'stop', ask: { do: 'stop' } };
const next: Pressed = { control: 'next', ask: { do: 'next' }, itemId: 'item-1' };
const previous: Pressed = { control: 'previous', ask: { do: 'previous' }, itemId: 'item-1' };
const intro: Pressed = { control: 'skip', ask: { do: 'skip', part: 'intro' }, itemId: 'item-1' };
const subtitles: Pressed = { control: 'subtitles', ask: { do: 'subtitles', track: null }, itemId: 'item-1' };
const surround: Pressed = { control: 'audio', ask: { do: 'audio', track: 'a1' }, twin: { do: 'audio', track: 'a2' }, itemId: 'item-1' };

/** Answers what is out until nothing more goes out, the level's time passing,
 *  and returns all that was sent after the first. */
async function rest(d: ReturnType<typeof device>, reply?: Partial<Reply>) {
  for (let i = 0; i < d.sent.length; i++) {
    await d.sent[i].answer(i ? undefined : reply);
    await d.pass(VOLUME_MS);
  }
  return d.bodies().slice(1);
}

test('14.C20: one ask at a time, the next when the one before is answered', async () => {
  const d = device();
  d.remote.press(forward);
  d.remote.press(pause);
  assert.equal(d.sent.length, 1);
  assert.equal(d.remote.busy('toggle'), true);
  assert.equal(d.remote.busy('forward'), true);
  await d.sent[0].answer();
  assert.deepEqual(d.bodies(), [{ do: 'forward' }, { do: 'pause' }]);
  assert.equal(d.remote.busy('forward'), false);
  await d.sent[1].answer();
  assert.equal(d.remote.idle, true);
  assert.deepEqual(
    d.answered.map((a) => a.control),
    ['forward', 'toggle'],
  );
});

test('14.C20: ten quick presses on forward are all asked, one after the other; an eleventh that waits is not', async () => {
  const d = device();
  // The first is out at once, ten wait behind it, and no more.
  for (let i = 0; i < STEPS_WAITING + 1; i++) assert.equal(d.remote.press(i % 2 ? back : forward), true, String(i));
  assert.equal(d.remote.press(forward), false);
  assert.equal(STEPS_WAITING, 10);
  for (let i = 0; i < 11; i++) {
    assert.equal(d.sent.length, i + 1);
    await d.sent[i].answer();
  }
  assert.equal(d.sent.length, 11);
  assert.equal(d.remote.idle, true);
});

test('14.C20: a second press on any other button does nothing until the first is answered', async () => {
  const d = device();
  assert.equal(d.remote.press(pause), true);
  assert.equal(d.remote.press(pause), false);
  assert.equal(d.remote.press({ control: 'stop', ask: { do: 'stop' } }), true);
  assert.equal(d.remote.press({ control: 'stop', ask: { do: 'stop' } }), false);
  await d.sent[0].answer();
  await d.sent[1].answer();
  assert.deepEqual(d.bodies(), [{ do: 'pause' }, { do: 'stop' }]);
  assert.equal(d.remote.press(pause), true);
});

test('14.C20: the presses that wait are dropped when one is refused, and all that waits when one is not answered', async () => {
  const refused = device();
  refused.remote.press(forward);
  refused.remote.press(forward);
  refused.remote.press(back);
  refused.remote.press(pause);
  await refused.sent[0].answer({ outcome: 'silent' });
  assert.deepEqual(refused.bodies(), [{ do: 'forward' }, { do: 'pause' }]);

  const silent = device();
  silent.remote.press(forward);
  silent.remote.press(forward);
  silent.remote.press(pause);
  await silent.sent[0].answer({ outcome: 'no_answer' });
  assert.equal(silent.sent.length, 1);
  assert.equal(silent.remote.idle, true);
  assert.equal(silent.remote.busy('toggle'), false);
});

test('14.C20: an ask that means one title is not sent once the device plays another; play, stop and the level are', async () => {
  const d = device();
  d.remote.press(forward);
  d.remote.press(seek(5));
  d.remote.press(forward);
  d.remote.press(pause);
  d.item = 'item-2';
  await d.sent[0].answer();
  assert.deepEqual(d.bodies(), [{ do: 'forward' }, { do: 'pause' }]);
  assert.equal(d.remote.busy('seek'), false);
});

test("14.C20: a drag's newest place takes the one that waits", async () => {
  const d = device();
  d.remote.press(seek(10));
  d.remote.press(seek(20));
  d.remote.press(seek(30));
  assert.deepEqual(d.remote.asked('seek'), { do: 'seek', positionSec: 30 });
  await d.sent[0].answer();
  assert.deepEqual(d.bodies(), [
    { do: 'seek', positionSec: 10 },
    { do: 'seek', positionSec: 30 },
  ]);
});

test('14.C20: the level goes out two a second at most, the newest, and the last always', async () => {
  const d = device();
  assert.equal(VOLUME_MS, 500);
  d.remote.press(level(10));
  d.remote.press(level(20));
  await d.pass(100);
  await d.sent[0].answer();
  // Answered after 100 ms: the next is too soon yet.
  assert.equal(d.sent.length, 1);
  d.remote.press(level(30));
  await d.pass(399);
  assert.equal(d.sent.length, 1);
  await d.pass(1);
  assert.deepEqual(d.bodies(), [
    { do: 'volume', level: 10 },
    { do: 'volume', level: 30 },
  ]);
  // Another button's ask doesn't wait for the level's time.
  d.remote.press(level(40));
  d.remote.press(pause);
  await d.sent[1].answer();
  assert.deepEqual(d.bodies().at(-1), { do: 'pause' });
  await d.sent[2].answer({ outcome: 'no_answer' });
  await d.pass(VOLUME_MS);
  assert.deepEqual(d.bodies().at(-1), { do: 'volume', level: 40 });
});

test('14.C20: closed, what waits is left and the level set still goes out; without a connection, nothing does', async () => {
  const closed = device();
  closed.remote.press(forward);
  closed.remote.press(forward);
  closed.remote.press(level(55));
  closed.remote.close();
  await closed.sent[0].answer();
  assert.deepEqual(closed.bodies(), [{ do: 'forward' }, { do: 'volume', level: 55 }]);

  const dropped = device();
  dropped.remote.press(forward);
  dropped.remote.press(level(55));
  dropped.say({ connected: false });
  await dropped.sent[0].answer();
  await dropped.pass(VOLUME_MS);
  assert.equal(dropped.sent.length, 1);
});

test('14.C20: a 5.1 track refused with cannot_play is asked once more as its twin, and then nothing more', async () => {
  const pressed: Pressed = { control: 'audio', ask: { do: 'audio', track: 'a1' }, twin: { do: 'audio', track: 'a2' }, itemId: 'item-1' };
  const d = device();
  d.remote.press(pressed);
  await d.sent[0].answer({ outcome: 'cannot_play' });
  assert.deepEqual(d.bodies(), [
    { do: 'audio', track: 'a1' },
    { do: 'audio', track: 'a2' },
  ]);
  // The first refusal is told to nobody.
  assert.equal(d.answered.length, 0);
  assert.equal(d.remote.busy('audio'), true);
  await d.sent[1].answer({ outcome: 'cannot_play' });
  assert.equal(d.sent.length, 2);
  assert.equal(d.remote.idle, true);
  assert.deepEqual(
    d.answered.map((a) => a.reply.outcome),
    ['cannot_play'],
  );

  // Not for any other refusal.
  const other = device();
  other.remote.press(pressed);
  await other.sent[0].answer({ outcome: 'needs_click' });
  assert.equal(other.sent.length, 1);
});

test('14.C20: stop, next and previous drop all that waits but the sound, and go out next', async () => {
  for (const leave of [stop, next, previous]) {
    const d = device();
    d.remote.press(forward);
    d.remote.press(forward);
    d.remote.press(intro);
    d.remote.press(subtitles);
    d.remote.press(pause);
    d.remote.press(level(30));
    d.remote.press(mute());
    d.remote.press(leave);
    for (const control of ['forward', 'back', 'skip', 'subtitles', 'toggle'] as const) {
      assert.equal(d.remote.busy(control), control === 'forward', `${leave.control} ${control}`);
    }
    assert.deepEqual(await rest(d), [leave.ask, { do: 'volume', level: 30 }, { do: 'volume', muted: true }], leave.control);
  }
});

test('14.C20: play or pause goes out next, before what waits, and so does mute', async () => {
  const d = device();
  d.remote.press(forward);
  d.remote.press(back);
  d.remote.press(subtitles);
  d.remote.press(pause);
  assert.deepEqual(await rest(d), [{ do: 'pause' }, { do: 'back' }, subtitles.ask]);

  const muted = device();
  muted.remote.press(forward);
  muted.remote.press(back);
  muted.remote.press(pause);
  muted.remote.press(mute());
  assert.deepEqual(await rest(muted), [{ do: 'volume', muted: true }, { do: 'pause' }, { do: 'back' }]);
});

test("14.C20: a drag's place and skip drop the steps and the place that wait, and go behind what is left", async () => {
  const d = device();
  d.remote.press(forward);
  d.remote.press(seek(10));
  d.remote.press(subtitles);
  d.remote.press(forward);
  d.remote.press(seek(20));
  assert.deepEqual(await rest(d), [subtitles.ask, { do: 'seek', positionSec: 20 }]);

  const skipped = device();
  skipped.remote.press(forward);
  skipped.remote.press(back);
  skipped.remote.press(seek(10));
  skipped.remote.press(forward);
  skipped.remote.press(subtitles);
  skipped.remote.press(intro);
  assert.deepEqual(await rest(skipped), [subtitles.ask, intro.ask]);

  // A drag leaves a skip that waits.
  const both = device();
  both.remote.press(forward);
  both.remote.press(intro);
  both.remote.press(seek(10));
  assert.deepEqual(await rest(both), [intro.ask, { do: 'seek', positionSec: 10 }]);
});

test('14.C20: a mute after a level: the level goes first, without waiting for its time', async () => {
  const d = device();
  d.remote.press(level(10));
  await d.sent[0].answer();
  d.remote.press(level(40));
  assert.equal(d.sent.length, 1);
  d.remote.press(mute());
  assert.deepEqual(d.bodies().at(-1), { do: 'volume', level: 40 });
  await d.sent[1].answer();
  assert.deepEqual(d.bodies().at(-1), { do: 'volume', muted: true });
  assert.equal(d.sent.length, 3);
});

test('14.C20: the sound keeps its order: a level takes the place of the level and the mute that wait', async () => {
  const unmutes = device();
  unmutes.remote.press(forward);
  unmutes.remote.press(mute());
  unmutes.remote.press(level(40));
  assert.equal(unmutes.remote.busy('mute'), false);
  assert.deepEqual(await rest(unmutes), [{ do: 'volume', level: 40 }]);

  const again = device();
  again.remote.press(forward);
  again.remote.press(level(20));
  again.remote.press(mute());
  again.remote.press(level(60));
  assert.deepEqual(await rest(again), [{ do: 'volume', level: 60 }]);

  // Play or pause pressed later goes before the sound that waits.
  const paused = device();
  paused.remote.press(forward);
  paused.remote.press(level(20));
  paused.remote.press(mute());
  paused.remote.press(pause);
  assert.deepEqual(await rest(paused), [{ do: 'pause' }, { do: 'volume', level: 20 }, { do: 'volume', muted: true }]);
});

test('14.C20: the sound stays wherever the level stays: not answered, and closed', async () => {
  const silent = device();
  silent.remote.press(forward);
  silent.remote.press(level(20));
  silent.remote.press(mute());
  assert.deepEqual(await rest(silent, { outcome: 'no_answer' }), [{ do: 'volume', level: 20 }, { do: 'volume', muted: true }]);

  const closed = device();
  closed.remote.press(forward);
  closed.remote.press(level(20));
  closed.remote.press(mute());
  closed.remote.close();
  assert.deepEqual(await rest(closed), [{ do: 'volume', level: 20 }, { do: 'volume', muted: true }]);
});

test('14.C20: what waits goes as soon as the device says so: play, pause, a title, no connection', async () => {
  for (const [pressed, word] of [
    [play, { state: 'playing' }],
    [pause, { state: 'paused' }],
    [mute(true), { muted: true }],
    [seek(5), { item: 'item-2' }],
  ] as const) {
    const d = device();
    d.state = pressed === play ? 'paused' : 'playing';
    d.remote.press(forward);
    d.remote.press(pressed);
    d.say(word);
    assert.equal(d.remote.busy(pressed.control), false, pressed.control);
    // The word after it doesn't bring it back.
    d.say({ state: 'buffering', muted: false, item: 'item-1' });
    assert.deepEqual(await rest(d), [], pressed.control);
    assert.equal(d.hearers.size, 0, pressed.control);
  }

  const gone = device();
  gone.remote.press(forward);
  gone.remote.press(stop);
  gone.remote.press(level(20));
  gone.remote.press(mute());
  gone.remote.close();
  gone.say({ connected: false });
  assert.equal(gone.hearers.size, 0);
  gone.say({ connected: true });
  assert.deepEqual(await rest(gone), []);
});

test('14.C20: a mute behind a level is judged once the level is answered', async () => {
  const d = device();
  d.remote.press(forward);
  d.remote.press(level(20));
  d.remote.press(mute(true));
  // Muted at the device while the level still waits, and while it is out.
  d.say({ muted: true });
  await d.sent[0].answer();
  d.say({ muted: true });
  assert.equal(d.remote.busy('mute'), true);
  // The level brought the sound back: the mute is still asked.
  d.say({ muted: false });
  await d.sent[1].answer();
  assert.deepEqual(d.bodies().at(-1), { do: 'volume', muted: true });

  // Unmuted by the level: the unmute that waited is done with.
  const unmute = device();
  unmute.muted = true;
  unmute.remote.press(level(20));
  unmute.remote.press(mute(false));
  unmute.say({ muted: false });
  await unmute.sent[0].answer();
  assert.equal(unmute.sent.length, 1);
  assert.equal(unmute.remote.idle, true);
});

test('14.C20: a 5.1 twin goes with its press: closed, the device gone or on another title', async () => {
  const voids: [string, (d: ReturnType<typeof device>) => void][] = [
    ['closed', (d) => d.remote.close()],
    ['no connection', (d) => d.say({ connected: false })],
    ['no connection for a while', (d) => (d.say({ connected: false }), d.say({ connected: true }))],
    ['another title', (d) => d.say({ item: 'item-2' })],
    ['another title and back', (d) => (d.say({ item: 'item-2' }), d.say({ item: 'item-1' }))],
    ['another title, unheard', (d) => (d.item = 'item-2')],
    ['stop', (d) => d.remote.press(stop)],
    ['next', (d) => d.remote.press(next)],
    ['previous', (d) => d.remote.press(previous)],
  ];
  for (const [why, happens] of voids) {
    const d = device();
    d.remote.press(surround);
    happens(d);
    await rest(d, { outcome: 'cannot_play' });
    assert.equal(d.bodies().filter((b) => b.do === 'audio').length, 1, why);
    assert.equal(d.hearers.size, 0, why);
  }
});

test('14.C20: the twin goes out behind what was pressed since to go first', async () => {
  const d = device();
  d.remote.press(surround);
  d.remote.press(subtitles);
  d.remote.press(level(20));
  d.remote.press(mute());
  d.remote.press(pause);
  assert.deepEqual(await rest(d, { outcome: 'cannot_play' }), [
    { do: 'pause' },
    { do: 'volume', level: 20 },
    { do: 'volume', muted: true },
    { do: 'audio', track: 'a2' },
    subtitles.ask,
  ]);
});

test('14.C20: two that ask one device send one at a time, in the order they began to wait', async () => {
  const lane = newLane();
  const first = device(lane);
  const second = device(lane);
  first.remote.press(forward);
  first.remote.press(level(30));
  // Closed with its level waiting, and another asks the same device.
  first.remote.close();
  second.remote.press(level(50));
  second.remote.press(back);
  assert.equal(second.sent.length, 0);
  assert.equal(second.remote.busy('back'), true);
  await first.sent[0].answer();
  assert.deepEqual(first.bodies().at(-1), { do: 'volume', level: 30 });
  assert.equal(second.sent.length, 0);
  await first.sent[1].answer();
  // The level of the one before is half a second old: the step goes first.
  assert.deepEqual(second.bodies(), [{ do: 'back' }]);
  await second.sent[0].answer();
  await second.pass(VOLUME_MS);
  assert.deepEqual(second.bodies(), [{ do: 'back' }, { do: 'volume', level: 50 }]);
});

test('14.C20: a clock that was set back holds no level up', async () => {
  const d = device();
  d.remote.press(level(10));
  await d.sent[0].answer();
  d.now -= 60_000;
  d.remote.press(level(20));
  assert.deepEqual(d.bodies().at(-1), { do: 'volume', level: 20 });
});

test('14.C20: what waits for another ask is looked at again as its turn comes', async () => {
  const lane = newLane();
  const first = device(lane);
  const second = device(lane);
  first.remote.press(pause);
  second.remote.press(forward);
  second.item = 'item-2';
  await first.sent[0].answer();
  assert.equal(second.sent.length, 0);
  assert.equal(second.remote.idle, true);
  assert.equal(lane.out, false);
});

test('14.C24 a stop goes out at once where a start holds the device’s lane: the start gives way', async () => {
  const lane = newLane();
  const d = device(lane);
  const release = lane.take();
  lane.yields(release);
  // Play or pause wait for the start's answer; a stop doesn't.
  d.remote.press(pause);
  assert.equal(d.sent.length, 0);
  d.remote.press(next);
  assert.equal(d.sent.length, 0);
  d.remote.press(stop);
  assert.deepEqual(d.bodies(), [{ do: 'stop' }]);
});

test('14.C20: an ask that throws counts as not answered', async () => {
  const answered: string[] = [];
  const remote = new Remote({
    send: () => Promise.reject(new Error('no')),
    device: () => ({ title: 'item-1', state: 'playing', muted: false, connected: true }),
    listen: () => () => {},
    lane: newLane(),
    now: () => 0,
    after: () => () => {},
    answered: (_, reply) => answered.push(reply.outcome),
    changed: () => {},
  });
  remote.press(pause);
  await turn();
  assert.deepEqual(answered, ['no_answer']);
  assert.equal(remote.idle, true);
});
