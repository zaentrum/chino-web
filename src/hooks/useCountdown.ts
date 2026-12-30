// The count before the player skips the intro or goes on to the next episode
// (spec/chino/playback.md, 11.8.2 and 11.8.3). It stands while the title is
// paused and goes on from where it stood, the rest of the running second
// included.

import { useEffect, useRef, useState } from 'react';

type Element = Pick<HTMLMediaElement, 'paused' | 'ended'>;

/** Paused, and not waiting for its stream: `wanted` is that the viewer wants it
 *  to play, `buffering` that it waits, `startPending` that the browser refused
 *  to start it. What the player tells the person's other devices. */
export function isPausedNotWaiting(v: Pick<Element, 'paused'>, wanted: boolean, buffering: boolean, startPending: boolean): boolean {
  return v.paused && !(wanted && buffering && !startPending);
}

/** Whether the count stands: paused as above, and the title has started and has
 *  not ended (a browser marks an ended one as paused). */
export function countdownStands(v: Element | null, wanted: boolean, buffering: boolean, startPending: boolean): boolean {
  return !!v && !v.ended && !startPending && isPausedNotWaiting(v, wanted, buffering, startPending);
}

/** The seconds left, null while not armed. Counts from `seconds` each time it is
 *  armed, not while `standing`, and calls `done` once as the last one ends. */
export function useCountdown(armed: boolean, seconds: number, standing: boolean, done: () => void): number | null {
  const [left, setLeft] = useState<number | null>(null);
  // What is left of the running second.
  const restRef = useRef(1000);
  const doneRef = useRef(done);
  doneRef.current = done;

  useEffect(() => {
    if (!armed) {
      setLeft(null);
      return;
    }
    if (left === null) {
      restRef.current = 1000;
      setLeft(seconds);
      return;
    }
    if (standing || left <= 0) return;
    const from = Date.now();
    let over = false;
    const t = window.setTimeout(() => {
      over = true;
      restRef.current = 1000;
      setLeft(Math.max(0, left - 1));
      if (left <= 1) doneRef.current();
    }, restRef.current);
    return () => {
      window.clearTimeout(t);
      if (!over) restRef.current = Math.max(0, restRef.current - (Date.now() - from));
    };
  }, [armed, seconds, standing, left]);

  return armed ? left : null;
}
