// A `start` of another device, as it reaches this tab (lib/deviceTabs.ts):
// what is checked before anything here is opened, closed or paused, the player
// it is opened in, and the way back where nothing comes of it. Loaded when a
// start comes. No React: startTaker.test.ts runs it under node --test.

import type { Ask } from './devices.ts';
import type { Answer, ScreenPlayer } from './deviceTabs.ts';
import { keepReturn, playerPath, putOrder, StartOrder, startWish, type StartReason, type StartWish } from './deviceStart.ts';

/** How long the look at the title may take, before this device's own is left. */
const LOOK_MS = 5_000;

export interface TakerDeps {
  /** The player's page on this tab (lib/devicePlayers.ts). */
  screen(): ScreenPlayer | null;
  /** Whether a page may start with sound here without a click. */
  maySound(): Promise<boolean>;
  /** Whether this device can have the title at all: asked before its own is
   *  left. null: yes. */
  look(wish: StartWish, signal: AbortSignal): Promise<StartReason | null>;
  /** Opens the player; the call that takes it back (lib/openInPage.ts). */
  open(path: string): (() => void) | null;
  /** The app's path on screen. */
  here(): string;
}

const no = (reason: StartReason): Answer => ({ done: false, reason });

export async function startTitle(
  ask: Ask,
  holds: () => boolean,
  until: number,
  signal: AbortSignal,
  deps: TakerDeps,
): Promise<Answer | null> {
  if (!holds()) return null;
  const wish = startWish(ask);
  if (!wish) return no('cannot_play');
  const player = deps.screen();
  const shown = player?.shows?.() ?? null;
  if (shown?.covered) return no('not_now');
  if (!wish.paused && !(await deps.maySound())) return no('needs_click');
  // A title that plays here is not left for one this device cannot have.
  if (shown || player?.playing()) {
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), LOOK_MS);
    const found = await deps.look(wish, limit.signal).catch(() => 'not_now' as const);
    clearTimeout(timer);
    if (found) return no(found);
  }
  const left = shown && { itemId: shown.itemId, extraId: shown.extraId, positionSec: shown.positionSec, paused: shown.paused };
  if (shown) await shown.save();
  if (signal.aborted) return no('not_now');

  const order = new StartOrder(wish, until);
  const stop = () => order.fail('not_now');
  signal.addEventListener('abort', stop);
  putOrder(order);
  const path = playerPath(wish.itemId, wish.extraId);
  const back = deps.open(path);
  if (!back) order.fail('not_now');
  const result = await order.result;
  signal.removeEventListener('abort', stop);
  if (result.done) return result;
  // Where the person has stepped away already, that is where they are.
  if (back && deps.here() === path) {
    if (left) keepReturn({ ...left, stop: signal.aborted });
    back();
  }
  return result;
}
