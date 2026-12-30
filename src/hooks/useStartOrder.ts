import { useEffect, useRef, useState } from 'react';
import { tabMayWrite } from '../auth/tabAccount';
import { goOnAt, takeAnswerOf, takeOver, takeUrl, type StartOrder, type StartWish, type TakeAnswer } from '../lib/deviceStart';
import type { PlaySession } from '../lib/playSession';

// The player that carries out a `start` of another device (lib/deviceStart.ts).
// The title is loaded and held, paused and without a sound or a saved place,
// until it can play; then what another device plays is taken over; then it
// goes on, its place is saved and the ask is answered. A click or a key here
// ends it, as back does: the person is at this device. Once a take is sent
// they do nothing: the other device may have stopped by then.

/** How often it is looked whether the title can play. */
const LOOK_MS = 100;
/** How long a `take` is waited for. */
const TAKE_LIMIT_MS = 10_000;
/** Keys that only move about. */
const PASSING_KEYS = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta']);

/** The player, as the order works it. */
export interface StartedPlayer {
  video(): HTMLVideoElement | null;
  /** Why it plays nothing; null while it may still. */
  failure(): 'cannot_play' | 'title_not_found' | null;
  /** Chooses the tracks asked for; null while the title's are not known. */
  choose(wish: StartWish): Promise<void> | null;
  /** It can play, where it is to begin. */
  loaded(): boolean;
  duration(): number;
  /** Plays on, muted with "unmute" where the browser wants that. */
  play(): void;
  /** Saves where it stands, where the title has a place. */
  save(): Promise<void>;
}

async function postTake(old: string, own: string, bearer: string): Promise<TakeAnswer> {
  if (!tabMayWrite(bearer)) return { kind: 'refused' };
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), TAKE_LIMIT_MS);
  try {
    const r = await fetch(takeUrl(old), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ session: own }),
      signal: limit.signal,
    });
    return takeAnswerOf(r.status, await r.json().catch(() => null));
  } catch {
    return { kind: 'no_answer' };
  } finally {
    clearTimeout(timer);
  }
}

const until = (when: () => boolean, order: StartOrder) =>
  new Promise<void>((done) => {
    const timer = setInterval(() => {
      if (!when() && !order.over && order.inTime()) return;
      clearInterval(timer);
      done();
    }, LOOK_MS);
  });

async function goOn(order: StartOrder, player: () => StartedPlayer, session: PlaySession, bearer: () => string | undefined) {
  const { wish } = order;
  let said: number | null = null;
  let paused = wish.paused;
  let taken = false;
  if (wish.session && session.takes()) {
    const took = await takeOver(
      {
        take: async (old, own) => {
          order.sending = true;
          order.sent = true;
          const answer = await postTake(old, own, bearer() ?? '');
          order.sending = false;
          return answer;
        },
        own: () => session.id(),
        again: async () => {
          await session.reopen();
          const id = session.id();
          if (!id) return null;
          await until(() => player().loaded(), order);
          return { id, waits: !!session.takes() };
        },
        may: () => !order.over && order.inTime(),
      },
      wish.session,
    );
    // Ended meanwhile: the title stands at its saved place.
    if (order.over) return;
    if (took.kind === 'failed') return order.fail('not_now');
    if (took.kind === 'taken') {
      order.took();
      taken = true;
      said = took.positionSec;
      paused = took.paused;
    }
  }
  session.tookOver();
  const video = player().video();
  if (!video || order.over) return order.fail('cannot_play');
  // Where nothing was taken the ask's time still holds. The clock is read
  // here: after a sleep the order's own timer is behind.
  if (!taken && !order.inTime()) return order.fail('not_now');
  const at = goOnAt(said, video.currentTime, player().duration());
  if (taken && Math.abs(video.currentTime - at) > 0.5) video.currentTime = at;
  if (!paused) {
    order.going = true;
    if (taken || wish.local) player().play();
    else {
      // Nothing was stopped for it yet: without its sound it does not begin.
      video.muted = false;
      try {
        await video.play();
      } catch (e) {
        return order.fail((e as { name?: string }).name === 'NotAllowedError' ? 'needs_click' : 'cannot_play');
      }
      if (order.over) return;
      player().play();
    }
  }
  await player().save();
  order.finish({ done: true, state: paused ? 'paused' : 'playing', positionSec: Math.floor(at) });
}

/** Carries `order` out; true while it is under way. */
export function useStartOrder(
  order: StartOrder | null,
  player: StartedPlayer,
  session: PlaySession,
  bearer: string | undefined,
): boolean {
  const latest = useRef({ player, bearer });
  latest.current = { player, bearer };
  const [pending, setPending] = useState(() => !!order && !order.over);

  useEffect(() => {
    if (!order || order.over) return;
    const cancel = (e: Event) => {
      if (e instanceof KeyboardEvent && PASSING_KEYS.has(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!order.sent) order.fail('not_now');
    };
    if (!order.wish.local) {
      window.addEventListener('click', cancel, true);
      window.addEventListener('keydown', cancel, true);
    }
    let tracks: 'unknown' | 'choosing' | 'chosen' = 'unknown';
    const look = setInterval(() => {
      const p = latest.current.player;
      const failure = p.failure();
      if (failure) return order.fail(failure);
      if (tracks === 'unknown') {
        const choosing = p.choose(order.wish);
        if (!choosing) return;
        tracks = 'choosing';
        void choosing.catch(() => undefined).then(() => (tracks = 'chosen'));
        return;
      }
      if (tracks !== 'chosen' || !p.loaded()) return;
      clearInterval(look);
      void goOn(order, () => latest.current.player, session, () => latest.current.bearer);
    }, LOOK_MS);
    const stop = () => {
      clearInterval(look);
      window.removeEventListener('click', cancel, true);
      window.removeEventListener('keydown', cancel, true);
    };
    void order.result.then((result) => {
      stop();
      if (result.done) setPending(false);
    });
    return stop;
  }, [order, session]);

  return pending;
}
