// The count before a skip or the next episode, against a clock the test moves:
// what stops it, what arms it again and when it acts.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countdownStands, isPausedNotWaiting, useCountdown } from './useCountdown';

const done = vi.fn();

interface Props {
  armed: boolean;
  standing: boolean;
}

/** The hook with three seconds, mounted; `set` changes what it is told. */
function mount(first: Partial<Props> = {}) {
  let props: Props = { armed: true, standing: false, ...first };
  const hook = renderHook((p: Props) => useCountdown(p.armed, 3, p.standing, done), { initialProps: props });
  return {
    left: () => hook.result.current,
    set(next: Partial<Props>) {
      props = { ...props, ...next };
      hook.rerender(props);
    },
  };
}

const wait = async (ms: number) => {
  // A second at a time, so that each count is drawn before the next runs.
  for (let t = 0; t < ms; t += 100) await act(() => vi.advanceTimersByTimeAsync(Math.min(100, ms - t)));
};

describe('the countdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    done.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('counts down and acts once', async () => {
    const c = mount();
    expect(c.left()).toBe(3);
    await wait(1_000);
    expect(c.left()).toBe(2);
    await wait(1_900);
    expect(done).not.toHaveBeenCalled();
    await wait(100);
    expect(done).toHaveBeenCalledTimes(1);
    await wait(60_000);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('stands with one second left for a minute, then goes on from there', async () => {
    const c = mount();
    await wait(2_000);
    c.set({ standing: true });
    await wait(60_000);
    expect(c.left()).toBe(1);
    expect(done).not.toHaveBeenCalled();
    c.set({ standing: false });
    await wait(900);
    expect(done).not.toHaveBeenCalled();
    await wait(100);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('keeps the rest of the running second over ten pauses', async () => {
    const c = mount();
    for (let i = 0; i < 10; i++) {
      await wait(200);
      c.set({ standing: true });
      await wait(5_000);
      c.set({ standing: false });
    }
    expect(c.left()).toBe(1);
    expect(done).not.toHaveBeenCalled();
    await wait(900);
    expect(done).not.toHaveBeenCalled();
    await wait(100);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('shows the full number while armed on a paused title', async () => {
    const c = mount({ standing: true });
    await wait(60_000);
    expect(c.left()).toBe(3);
    expect(done).not.toHaveBeenCalled();
  });

  it('does nothing after a jump out, and counts from the full number after a jump back', async () => {
    const c = mount();
    await wait(2_500);
    c.set({ armed: false });
    expect(c.left()).toBeNull();
    await wait(60_000);
    expect(done).not.toHaveBeenCalled();
    c.set({ armed: true });
    expect(c.left()).toBe(3);
    await wait(2_900);
    expect(done).not.toHaveBeenCalled();
    await wait(100);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('counts from the full number after a jump out and back while paused', async () => {
    const c = mount();
    await wait(2_500);
    c.set({ standing: true });
    c.set({ armed: false });
    c.set({ armed: true });
    expect(c.left()).toBe(3);
    c.set({ standing: false });
    await wait(2_900);
    expect(done).not.toHaveBeenCalled();
    await wait(100);
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe('what stands the countdown', () => {
  const paused = { paused: true, ended: false };

  it('a pause by the person or another device', () => {
    expect(countdownStands(paused, false, false, false)).toBe(true);
    // Also while a source is built again under it.
    expect(countdownStands(paused, false, true, false)).toBe(true);
    expect(countdownStands(paused, true, false, false)).toBe(true);
  });

  it('not a title that plays, waits for its stream or has not started', () => {
    expect(countdownStands({ paused: false, ended: false }, true, true, false)).toBe(false);
    expect(countdownStands(paused, true, true, false)).toBe(false);
    expect(countdownStands(paused, true, false, true)).toBe(false);
    expect(countdownStands(null, false, false, false)).toBe(false);
  });

  it('not a title that has ended, which the browser marks as paused', () => {
    expect(countdownStands({ paused: true, ended: true }, true, false, false)).toBe(false);
  });

  it('other devices hear paused of a title the browser refused to start', () => {
    expect(isPausedNotWaiting(paused, true, true, true)).toBe(true);
    expect(isPausedNotWaiting(paused, true, true, false)).toBe(false);
  });
});
