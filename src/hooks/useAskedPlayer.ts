import { useEffect, useRef } from 'react';
import { obeyAsk, type AskedControls } from '../lib/deviceAsks';
import { playingChanged, takeAsks, type OnScreen } from '../lib/devicePlayers';
import type { ScreenPlayer } from '../lib/deviceTabs';
import { senderName } from '../lib/deviceWords';
import { toApp } from '../lib/basepath';
import { ASKED_FROM_KEY } from '../lib/accountData';

// The player's page as the person's other devices ask it (lib/deviceAsks.ts):
// the player, or the page that says why there is none, which refuses with
// that reason - an ask is no way around the limit of streams, a stopped
// stream or a title that is gone.
//
// Who asked for the next or the previous episode goes along to its page, held
// with that episode's id and the account: no other title's page shows it.

/** How long that page takes it. */
export const ASKED_FROM_MS = 20_000;

export function holdAskedFrom(sender: string, itemId: string, account: string | null): void {
  try {
    window.sessionStorage.setItem(ASKED_FROM_KEY, JSON.stringify({ from: sender, item: itemId, account, at: Date.now() }));
  } catch {
    /* storage off: the next page shows no line */
  }
}

interface Held {
  from?: unknown;
  item?: unknown;
  account?: unknown;
  at?: unknown;
}

/** What is held for the page of `itemId`, null for another's. */
function heldFor(itemId: string): Held | null {
  try {
    const raw = window.sessionStorage.getItem(ASKED_FROM_KEY);
    const held = raw ? (JSON.parse(raw) as Held) : null;
    return held?.item === itemId ? held : null;
  } catch {
    return null;
  }
}

/** Who asked for the episode this page shows; "" for a sender without a name,
 *  null where nobody did. */
export function askedFromOf(itemId: string, account: string | null): string | null {
  const held = heldFor(itemId);
  const fresh = typeof held?.at === 'number' && Date.now() - held.at < ASKED_FROM_MS;
  return fresh && held?.account === account && typeof held.from === 'string' ? held.from : null;
}

/** The page has read it: it is said once. */
export function dropAskedFrom(itemId: string): void {
  try {
    if (heldFor(itemId)) window.sessionStorage.removeItem(ASKED_FROM_KEY);
  } catch {
    /* storage off: nothing is held */
  }
}

/** A page as the asks reach it: once one of them leaves it (next, previous,
 *  stop), every further one is `not_now` until it is gone - a pause right
 *  behind a next must not be answered as done while the next one plays. A page
 *  the browser kept and shows again takes them anew. */
function takeUntilLeft(player: ScreenPlayer): () => void {
  let leaving = false;
  const back = (e: PageTransitionEvent) => {
    if (e.persisted) leaving = false;
  };
  window.addEventListener('pageshow', back);
  const leave = takeAsks({
    ...player,
    shows: () => (leaving ? null : (player.shows?.() ?? null)),
    obey: async (ask, holds) => {
      if (leaving) return { answer: { done: false, reason: 'not_now' } };
      const obeyed = await player.obey(ask, holds);
      if (obeyed?.after) leaving = true;
      return obeyed;
    },
  });
  return () => {
    window.removeEventListener('pageshow', back);
    leave();
  };
}

/** The player takes the asks: `controls` are its own, `asked` shows its
 *  controls with who asked ("" for a sender without a name). */
export function useAskedPlayer({
  controls,
  shows,
  playing,
  asked,
}: {
  controls: () => AskedControls;
  shows: () => OnScreen;
  playing: boolean;
  asked: (sender: string) => void;
}): void {
  const latest = useRef({ controls, shows, playing, asked });
  latest.current = { controls, shows, playing, asked };
  const since = useRef(Date.now());

  useEffect(
    () =>
      takeUntilLeft({
        real: true,
        playing: () => latest.current.playing,
        since: () => since.current,
        shows: () => latest.current.shows(),
        obey: async (ask, holds) => {
          if (!holds()) return null;
          const obeyed = await obeyAsk(ask, latest.current.controls());
          if (obeyed.answer.done) latest.current.asked(senderName(ask.from));
          return obeyed;
        },
      }),
    [],
  );

  useEffect(() => {
    if (playing) since.current = Date.now();
    playingChanged();
  }, [playing]);
}

/** The page shows no player: it says why, and `stop` leaves it all the same.
 *  null while there is a player. */
export function useNoPlayerAsks(reason: string | null): void {
  useEffect(() => {
    if (reason === null) return;
    const since = Date.now();
    return takeUntilLeft({
      real: false,
      playing: () => false,
      since: () => since,
      obey: async (ask) => {
        if (ask.do !== 'stop') return { answer: { done: false, reason } };
        return {
          answer: { done: true },
          after: () => {
            if (window.history.length > 1) window.history.back();
            else window.location.assign(toApp('/'));
          },
        };
      },
    });
  }, [reason]);
}
