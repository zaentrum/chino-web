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
  const d = {
    item: 'item-1' as string | null,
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
    itemId: () => d.item,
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
  d.remote.press(forward);
  d.remote.press(seek(5));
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

test('14.C20: closed, what waits is left and the level set still goes out; dropped, nothing does', async () => {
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
  dropped.remote.drop();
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

test('14.C20: an ask that throws counts as not answered', async () => {
  const answered: string[] = [];
  const remote = new Remote({
    send: () => Promise.reject(new Error('no')),
    itemId: () => 'item-1',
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
