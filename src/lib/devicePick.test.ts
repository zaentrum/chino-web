import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveAsk, moveHere, startOnChosen, type ChosenDeps, type HereDeps } from './devicePick.ts';
import { dismissStart, startSaid } from './deviceMove.ts';
import { orderFor } from './deviceStart.ts';
import type { PlayingDevice } from './deviceBar.ts';
import type { StartAsk } from './deviceSend.ts';

const from = (playing: Partial<PlayingDevice['playing']> = {}): PlayingDevice => ({
  ref: 'd_tv',
  name: 'Living Room TV',
  kind: 'tv',
  connected: true,
  can: ['play'],
  heardAt: 1_000,
  playing: { itemId: 'i1', session: 's_old', state: 'paused', positionSec: 61.5, durationSec: 600, audio: 'a1', subtitle: null, ...playing },
});

test('14.C24 a move carries the title, the place, the tracks, the state and the stream', () => {
  assert.deepEqual(moveAsk(from(), 5_000), { do: 'start', itemId: 'i1', positionSec: 61, audio: 'a1', subtitle: null, paused: true, session: 's_old' });
  // A title that plays has gone on since it was heard of; an extra keeps its id.
  const playing = moveAsk(from({ state: 'playing', extraId: 'x1', subtitle: 's1', audio: null }), 5_000);
  assert.deepEqual(playing, { do: 'start', itemId: 'i1', extraId: 'x1', positionSec: 65, subtitle: 's1', paused: false, session: 's_old' });
  assert.equal('positionSec' in moveAsk(from({ positionSec: null }), 5_000), false);
});

function chosen(tracks: () => Promise<object> = async () => ({ audio: 'a2', subtitle: 's3' })) {
  const sent: StartAsk[] = [];
  const played: string[] = [];
  const deps: ChosenDeps = {
    send: async (_ref, ask) => {
      sent.push(ask);
      return 'done';
    },
    choose: () => {},
    heardAt: () => null,
    play: async (ref) => void played.push(ref),
    chosen: () => 'd_tv',
    tracks,
  };
  return { deps, sent, played };
}
const press = { itemId: 'i1', title: 'Pioneer One', code: null, over: false };

test('14.C24 play on the chosen device is a start with this page’s place and this browser’s tracks', async () => {
  const s = chosen();
  await startOnChosen(s.deps, { ...from(), playing: null }, { ...press, positionSec: 120 });
  assert.deepEqual(s.sent, [{ do: 'start', itemId: 'i1', positionSec: 120, audio: 'a2', subtitle: 's3' }]);
  // No place: the title's own, there. Tracks that couldn't be read: its own.
  const t = chosen(async () => Promise.reject(new Error('no')));
  await startOnChosen(t.deps, { ...from(), playing: null }, press);
  assert.deepEqual(t.sent, [{ do: 'start', itemId: 'i1' }]);
});

test('14.C24 a title already on the chosen device: play asks play, start over a start at 0', async () => {
  const s = chosen();
  await startOnChosen(s.deps, from(), { ...press, positionSec: 120 });
  assert.deepEqual(s.played, ['d_tv']);
  assert.deepEqual(s.sent, []);
  await startOnChosen(s.deps, from(), { ...press, over: true });
  assert.equal(s.sent[0].positionSec, 0);
  // The film's extra that plays there is another title.
  await startOnChosen(s.deps, from({ extraId: 'x1' }), press);
  assert.equal(s.sent.length, 2);
});

test('14.C24 a move here opens the player with the order, and says nothing where it comes off', async () => {
  dismissStart();
  let here = '/';
  const deps: HereDeps = {
    open: (path) => {
      here = path;
      return () => (here = '/');
    },
    here: () => here,
    heardAt: () => 3,
    now: () => Date.now(),
  };
  const done = moveHere(deps, from());
  const order = orderFor('i1', null)!;
  assert.equal(here, '/player/i1');
  assert.equal(order.wish.local, true);
  assert.equal(order.wish.session, 's_old');
  assert.equal(order.wish.from, 'Living Room TV');
  order.finish({ done: true, state: 'paused', positionSec: 61 });
  await done;
  assert.equal(here, '/player/i1');
  assert.equal(startSaid(), null);
});

test('14.C24 a move here that fails goes back and says why: this browser’s reason, else the other device', async () => {
  for (const [reason, outcome, name] of [
    ['cannot_play', 'cannot_play', 'This browser'],
    ['title_not_found', 'cannot_play', 'This browser'],
    ['too_many_streams', 'too_many_streams', 'This browser'],
    ['not_now', 'no_answer', 'Living Room TV'],
  ] as const) {
    dismissStart();
    let here = '/';
    const done = moveHere({ open: (p) => ((here = p), () => (here = '/')), here: () => here, heardAt: () => 3, now: () => Date.now() }, from());
    orderFor('i1', null)!.fail(reason);
    await done;
    assert.equal(here, '/');
    assert.deepEqual(startSaid(), { ref: 'd_tv', name, outcome, heardAt: 3 });
  }
});

test('14.C24 a move here the person stepped away from says nothing and takes nothing back', async () => {
  dismissStart();
  let back = 0;
  const done = moveHere({ open: () => () => back++, here: () => '/search', heardAt: () => 3, now: () => Date.now() }, from());
  orderFor('i1', null)!.fail('not_now');
  await done;
  assert.equal(back, 0);
  assert.equal(startSaid(), null);
});

test('14.C24 the choice ended or changed while the tracks were read: nothing goes to the device', async () => {
  for (const now of [null, 'd_other']) {
    let chosenNow: string | null = 'd_tv';
    const s = chosen(async () => ((chosenNow = now), {}));
    await startOnChosen({ ...s.deps, chosen: () => chosenNow }, { ...from(), playing: null }, press);
    assert.deepEqual(s.sent, []);
  }
});
