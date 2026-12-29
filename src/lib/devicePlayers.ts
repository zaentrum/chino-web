// The player's page on this tab, as another device's asks reach it: the
// player while there is one, or the page that says why there is none. The
// connection (hooks/useDevices.ts) reads it; it need not be up for a page to
// say it is here.

import type { ScreenPlayer } from './deviceTabs.ts';

let screen: ScreenPlayer | null = null;
const listeners = new Set<() => void>();

function changed(): void {
  listeners.forEach((l) => l());
}

/** The page takes the asks from here on; the call that leaves them. */
export function takeAsks(player: ScreenPlayer): () => void {
  screen = player;
  changed();
  return () => {
    if (screen !== player) return;
    screen = null;
    changed();
  };
}

export function screenPlayer(): ScreenPlayer | null {
  return screen;
}

/** A title started or stopped playing. */
export function playingChanged(): void {
  changed();
}

export function onScreenChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
