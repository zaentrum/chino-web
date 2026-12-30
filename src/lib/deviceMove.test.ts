import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { dismissStart, handedOver, moveOut, oneHere, startElsewhere, startingNow, startSaid, type MoveDeps, type Started } from './deviceMove.ts';
import { laneOf } from './deviceLane.ts';
import { startOutcomeOf, type AskOutcome } from './deviceBar.ts';
import { sendAsk, START_WAIT_MS, type StartAsk } from './deviceSend.ts';

const ask: StartAsk = { do: 'start', itemId: 'i1', session: 's1' };
const playing = { itemId: 'i1', title: 'Pioneer One' };
// Each test its own device: the page's lanes are kept.
let n = 0;
const device = () => ({ ref: `d_${++n}`, name: 'Bedroom TV' });

function stand() {
  const sent: { ref: string; ask: StartAsk; giveUp: AbortSignal; answer: (o: AskOutcome) => void }[] = [];
  const chosen: string[] = [];
  const deps: MoveDeps = {
    send: (ref, a, giveUp) => new Promise((answer) => sent.push({ ref, ask: a, giveUp, answer })),
    choose: (ref) => chosen.push(ref),
    heardAt: () => 7,
  };
  return { deps, sent, chosen };
}

beforeEach(() => dismissStart());

test('14.C24 a start is under way until the device answers, and then the device is chosen', async () => {
  const s = stand();
  const tv = device();
  const done = startElsewhere(s.deps, tv, ask, playing)!;
  assert.deepEqual(startingNow()?.playing, playing);
  assert.equal(moveOut(), true);
  assert.deepEqual(s.chosen, []);
  s.sent[0].answer('done');
  assert.equal(await done, 'done');
  assert.equal(startingNow(), null);
  assert.deepEqual(s.chosen, [tv.ref]);
  assert.equal(startSaid(), null);
});

test('14.C24 one start at a time, whatever the row', async () => {
  const s = stand();
  const done = startElsewhere(s.deps, device(), ask, playing)!;
  assert.equal(startElsewhere(s.deps, device(), ask, playing), null);
  let ran = false;
  await oneHere(async () => void (ran = true));
  assert.equal(ran, false);
  s.sent[0].answer('done');
  await done;
  assert.equal(s.sent.length, 1);

  let release!: () => void;
  const here = oneHere(() => new Promise<void>((r) => (release = r)));
  assert.equal(startElsewhere(s.deps, device(), ask, playing), null);
  release();
  await here;
  assert.equal(moveOut(), false);
});

test('14.C24 a start that fails says so, of the device as it was last heard of', async () => {
  const s = stand();
  const tv = device();
  const done = startElsewhere(s.deps, tv, ask, playing)!;
  s.sent[0].answer('cannot_play');
  await done;
  assert.deepEqual(startSaid(), { ref: tv.ref, name: 'Bedroom TV', outcome: 'cannot_play', heardAt: 7 });
  assert.deepEqual(s.chosen, []);
  // The next start says nothing of the last.
  void startElsewhere(s.deps, tv, ask, playing);
  assert.equal(startSaid(), null);
  s.sent[1].answer('done');
});

test('14.C24 a start goes in the device’s queue, behind the ask that is out', async () => {
  const s = stand();
  const tv = device();
  const release = laneOf(tv.ref).take();
  const done = startElsewhere(s.deps, tv, ask, playing)!;
  assert.equal(s.sent.length, 0);
  release();
  assert.equal(s.sent.length, 1);
  assert.equal(laneOf(tv.ref).out, true);
  s.sent[0].answer('done');
  await done;
  assert.equal(laneOf(tv.ref).out, false);
});

test('14.C24 a stop to the device ends the start on this side, at once and silently', async () => {
  for (const waited of [false, true]) {
    const s = stand();
    const tv = device();
    const release = waited ? laneOf(tv.ref).take() : null;
    const done: Promise<Started> = startElsewhere(s.deps, tv, ask, playing)!;
    laneOf(tv.ref).stopping();
    assert.equal(await done, 'given_up');
    assert.equal(startingNow(), null);
    assert.equal(startSaid(), null);
    assert.equal(s.sent[0]?.giveUp.aborted ?? true, true);
    release?.();
    // Nothing of it goes out later, and its late answer changes nothing.
    assert.equal(s.sent.length, waited ? 0 : 1);
    assert.equal(laneOf(tv.ref).out, false);
    s.sent[0]?.answer('done');
    assert.deepEqual(s.chosen, []);
  }
});

test('14.C24 the title handed over from here chooses the device before the player leaves', async () => {
  const s = stand();
  const tv = device();
  const done = startElsewhere(s.deps, tv, ask, playing)!;
  handedOver('another');
  assert.deepEqual(s.chosen, []);
  handedOver('i1');
  assert.deepEqual(s.chosen, [tv.ref]);
  s.sent[0].answer('done');
  await done;
});

test('14.C24 what a refused start says: every reason a sentence', () => {
  assert.equal(startOutcomeOf(200, undefined), 'done');
  assert.equal(startOutcomeOf(409, 'needs_click'), 'needs_click');
  assert.equal(startOutcomeOf(409, 'cannot_play'), 'cannot_play');
  assert.equal(startOutcomeOf(409, 'title_not_found'), 'cannot_play');
  assert.equal(startOutcomeOf(409, 'too_many_streams'), 'too_many_streams');
  for (const [status, reason] of [[409, 'not_now'], [409, 'session_ended'], [429, undefined], [504, undefined], [404, undefined]] as const) {
    assert.equal(startOutcomeOf(status, reason), 'no_answer');
  }
});

test('14.C24 a start is waited for 21 seconds, any other ask 3', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const never = { fetch: () => new Promise<Response>(() => {}), bearer: () => 'b', renewBearer: async () => undefined };
  let start: AskOutcome | undefined;
  void sendAsk(never, 'd', ask, null).then((o) => (start = o));
  t.mock.timers.tick(START_WAIT_MS - 1);
  await Promise.resolve();
  assert.equal(start, undefined);
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(start, 'no_answer');
  assert.equal(START_WAIT_MS, 21_000);
});
