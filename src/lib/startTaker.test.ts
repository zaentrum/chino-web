// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTitle, type TakerDeps } from './startTaker.ts';
import { forgetReturn, orderFor, returnOf } from './deviceStart.ts';
import type { OnScreen } from './devicePlayers.ts';
import type { ScreenPlayer } from './deviceTabs.ts';
import type { Ask } from './devices.ts';

const ask = (more: Partial<Ask> = {}): Ask => ({ id: '1', from: 'Living Room TV', until: 0, do: 'start', itemId: 't2', ...more });

/** A tab: a player with a title on it, or none, and what was done. */
function tab(o: { shows?: Partial<OnScreen> | null; sound?: boolean; found?: 'title_not_found' | 'not_now' | null } = {}) {
  const done: string[] = [];
  let here = o.shows ? '/player/t1' : '/';
  const shows: OnScreen | null = o.shows
    ? { itemId: 't1', extraId: null, positionSec: 40, paused: false, covered: false, save: async () => void done.push('save'), ...o.shows }
    : null;
  const player: ScreenPlayer | null = shows
    ? { real: true, playing: () => !shows.paused, since: () => 0, obey: async () => null, shows: () => shows }
    : null;
  const deps: TakerDeps = {
    screen: () => player,
    maySound: async () => {
      done.push('sound?');
      return o.sound !== false;
    },
    look: async () => {
      done.push('look');
      return o.found ?? null;
    },
    open: (path) => {
      done.push(`open ${path}`);
      const before = here;
      here = path;
      return () => {
        done.push('back');
        here = before;
      };
    },
    here: () => here,
  };
  const signal = new AbortController();
  const start = (more: Partial<Ask> = {}, holds = () => true) => startTitle(ask(more), holds, Date.now() + 20_000, signal.signal, deps);
  return { done, start, signal, leave: (to: string) => (here = to) };
}

/** The player, as far as the order goes. */
const order = () => new Promise<ReturnType<typeof orderFor>>((done) => setImmediate(() => done(orderFor('t2', null))));

test('14.C24: read too late, nothing is done and nothing answered', async () => {
  const t = tab();
  assert.equal(await t.start({}, () => false), null);
  assert.deepEqual(t.done, []);
});

test('14.C24: without sound it needs a click, before anything is opened, saved or paused; a paused start needs none', async () => {
  const refused = tab({ shows: {}, sound: false });
  assert.deepEqual(await refused.start(), { done: false, reason: 'needs_click' });
  assert.deepEqual(refused.done, ['sound?']);
  const paused = tab({ sound: false });
  const answer = paused.start({ paused: true });
  (await order())!.finish({ done: true, state: 'paused', positionSec: 0 });
  assert.deepEqual(await answer, { done: true, state: 'paused', positionSec: 0 });
  assert.deepEqual(paused.done, ['open /player/t2']);
});

test('14.C24: a title that plays here is left only for one this device can have, its place saved first', async () => {
  const missing = tab({ shows: {}, found: 'title_not_found' });
  assert.deepEqual(await missing.start(), { done: false, reason: 'title_not_found' });
  assert.deepEqual(missing.done, ['sound?', 'look']);
  const t = tab({ shows: {} });
  const answer = t.start();
  (await order())!.finish({ done: true, state: 'playing', positionSec: 5 });
  assert.deepEqual(await answer, { done: true, state: 'playing', positionSec: 5 });
  assert.deepEqual(t.done, ['sound?', 'look', 'save', 'open /player/t2']);
});

test('14.C24: a player under a dialog takes none', async () => {
  const t = tab({ shows: { covered: true } });
  assert.deepEqual(await t.start(), { done: false, reason: 'not_now' });
  assert.deepEqual(t.done, []);
});

test('14.C24: where nothing comes of it the page goes back, and the title that was left is found as it was', async () => {
  forgetReturn();
  const t = tab({ shows: { paused: true } });
  const answer = t.start();
  (await order())!.fail('cannot_play');
  assert.deepEqual(await answer, { done: false, reason: 'cannot_play' });
  assert.equal(t.done.at(-1), 'back');
  assert.deepEqual({ ...returnOf('t1', null), at: 0 }, { itemId: 't1', extraId: null, positionSec: 40, paused: true, stop: false, at: 0 });
});

test('14.C24: a stop ends it, and the title left stays stopped', async () => {
  forgetReturn();
  const t = tab({ shows: {} });
  const answer = t.start();
  await order();
  t.signal.abort();
  assert.deepEqual(await answer, { done: false, reason: 'not_now' });
  assert.equal(returnOf('t1', null)?.stop, true);
});

test('14.C24: a step of the person\'s own is not undone', async () => {
  forgetReturn();
  const t = tab({ shows: {} });
  const answer = t.start();
  const open = (await order())!;
  t.leave('/search');
  open.fail('not_now');
  await answer;
  assert.ok(!t.done.includes('back'));
  assert.equal(returnOf('t1', null), null);
});
