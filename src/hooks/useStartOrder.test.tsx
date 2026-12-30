// The order of a `start` in the player (hooks/useStartOrder.ts) against a
// stand-in player and take: what ends it, and what it then leaves alone.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { StartOrder, type StartResult, type StartWish } from '../lib/deviceStart';
import type { PlaySession } from '../lib/playSession';
import { pass } from '../test/server';
import { useStartOrder, type StartedPlayer } from './useStartOrder';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Case {
  wish?: Partial<StartWish>;
  /** How long the take takes, and what it says. */
  takeMs?: number;
  said?: { positionSec: number; state: 'playing' | 'paused' };
  loadMs?: number;
  refuses?: boolean;
}

function start(o: Case = {}) {
  const done: string[] = [];
  const wish: StartWish = { itemId: 'i1', extraId: null, positionSec: 60, audio: null, paused: false, session: 's_old', from: 'x', ...o.wish };
  const order = new StartOrder(wish, Date.now() + 20_000);
  let from: string | null = wish.session;
  vi.stubGlobal('fetch', async () => {
    done.push('take');
    await new Promise((ok) => setTimeout(ok, o.takeMs ?? 10));
    return { status: 200, json: async () => o.said ?? { positionSec: 60, state: 'playing' } };
  });
  const video = {
    currentTime: 60,
    muted: false,
    play: async () => {
      if (o.refuses) throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
      done.push('play');
    },
  };
  const loadAt = Date.now() + (o.loadMs ?? 0);
  const player: StartedPlayer = {
    video: () => video as unknown as HTMLVideoElement,
    failure: () => null,
    choose: () => Promise.resolve(),
    loaded: () => Date.now() >= loadAt,
    duration: () => 600,
    play: () => void done.push('play'),
    save: async () => void done.push('save'),
  };
  const session = { takes: () => from, id: () => 's_new', tookOver: () => (from = null) } as unknown as PlaySession;
  let result: StartResult | null = null;
  void order.result.then((r) => (result = r));
  renderHook(() => useStartOrder(order, player, session, 'token'));
  return { done, order, result: () => result };
}

/** A press of the person's: whether the page under it heard it. */
function press(type: 'click' | 'keydown'): boolean {
  const e = type === 'click' ? new MouseEvent(type, { bubbles: true, cancelable: true }) : new KeyboardEvent(type, { key: ' ', bubbles: true, cancelable: true });
  act(() => void window.dispatchEvent(e));
  return !e.defaultPrevented;
}

test('14.C24: a press before the take ends the start', async () => {
  const s = start({ loadMs: 2_000 });
  await pass(500);
  expect(press('click')).toBe(false);
  await pass(5_000);
  expect(s.result()).toEqual({ done: false, reason: 'not_now' });
  expect(s.done).toEqual([]);
});

test('14.C24: once the take is sent a click or a key does nothing, neither to the start nor to the player', async () => {
  const s = start({ takeMs: 2_000 });
  await pass(500);
  expect(s.done).toEqual(['take']);
  expect(press('click')).toBe(false);
  expect(press('keydown')).toBe(false);
  await pass(5_000);
  expect(s.result()).toEqual({ done: true, state: 'playing', positionSec: 60 });
  expect(s.done).toEqual(['take', 'play', 'save']);
});

test('14.C24: ended by a stop during the take, it neither plays nor saves', async () => {
  const s = start({ takeMs: 2_000 });
  await pass(500);
  act(() => s.order.fail('not_now'));
  await pass(5_000);
  expect(s.result()).toEqual({ done: false, reason: 'not_now' });
  expect(s.done).toEqual(['take']);
});

test('14.C24: the sound refused as play() is called, with nothing taken: needs_click', async () => {
  const s = start({ wish: { session: null }, refuses: true });
  await pass(1_000);
  expect(s.result()).toEqual({ done: false, reason: 'needs_click' });
});

test('14.C24: the old title was paused by the time it was taken: it stays paused', async () => {
  const s = start({ said: { positionSec: 60, state: 'paused' } });
  await pass(1_000);
  expect(s.result()).toEqual({ done: true, state: 'paused', positionSec: 60 });
  expect(s.done).toEqual(['take', 'save']);
});

test('14.C24: loaded after its time, as after a sleep that held the timers: nothing plays', async () => {
  const s = start({ wish: { session: null }, loadMs: 3_000 });
  await pass(500);
  // The clock goes on by an hour; no timer runs for it.
  vi.setSystemTime(Date.now() + 3_600_000);
  // And the source comes right after.
  await pass(3_000);
  expect(s.result()).toEqual({ done: false, reason: 'not_now' });
  expect(s.done).toEqual([]);
});
