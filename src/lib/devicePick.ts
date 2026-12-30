// What a chosen row of the list of devices does (spec/chino/casting.md 14.7.3
// and 14.7.7), and what a title's page does while a device is chosen. Loaded
// at the press. No React: devicePick.test.ts runs it under node --test.

import type { ChosenTracks } from './chosenTracks.ts';
import type { PlayingDevice } from './deviceBar.ts';
import { placeOf } from './deviceControls.ts';
import { dismissStart, say, startElsewhere, oneHere, type MoveDeps, type Started, type StartSaid } from './deviceMove.ts';
import { playerPath, putOrder, StartOrder, type StartReason } from './deviceStart.ts';
import { START_WAIT_MS, type StartAsk } from './deviceSend.ts';
import type { Device, Playing } from './devices.ts';

/** Where the title of a device stands now, in seconds. */
const standsAt = (d: PlayingDevice, now: number): number | undefined => {
  const at = placeOf(d, null, now)?.at ?? d.playing.positionSec;
  return typeof at === 'number' ? Math.floor(at) : undefined;
};

/** The title as the bar writes it while it is loaded elsewhere: its line
 *  stands where it was. */
export function loadingTitle(d: PlayingDevice, now: number): Playing {
  return { ...d.playing, state: 'loading', positionSec: standsAt(d, now) ?? null };
}

/** The `start` that moves the title of `d` to another device. */
export function moveAsk(d: PlayingDevice, now: number): StartAsk {
  const { itemId, extraId, audio, subtitle, state, session } = d.playing;
  const at = standsAt(d, now);
  return {
    do: 'start',
    itemId: itemId!,
    ...(extraId ? { extraId } : {}),
    ...(at !== undefined ? { positionSec: at } : {}),
    ...(audio ? { audio } : {}),
    ...(subtitle !== undefined ? { subtitle } : {}),
    paused: state === 'paused',
    session: session!,
  };
}

/** The title of `about` moves to `target`. */
export function moveTo(deps: MoveDeps, target: Device, about: PlayingDevice, now: number): Promise<Started> | null {
  return startElsewhere(deps, target, moveAsk(about, now), loadingTitle(about, now));
}

/** A title's page's press: **play**, **resume** or **start over**. */
export interface PagePress {
  itemId: string;
  title: string | null;
  code: string | null;
  /** Where this page would start; left out, the title's own saved place. */
  positionSec?: number;
  over: boolean;
}

export interface ChosenDeps extends MoveDeps {
  /** `play`, asked of a device that has the title. */
  play(ref: string): Promise<void>;
  /** The chosen device, as it is now. */
  chosen(): string | null;
  /** The tracks this browser would take (lib/chosenTracks.ts). */
  tracks(itemId: string): Promise<ChosenTracks>;
}

/** The press goes to the chosen device: `play` where the title is on it, else
 *  a `start`, `start over` one at 0. */
export async function startOnChosen(deps: ChosenDeps, device: Device, press: PagePress): Promise<void> {
  const on = device.playing;
  if (!press.over && on?.itemId === press.itemId && !on.extraId) return deps.play(device.ref);
  const tracks = await deps.tracks(press.itemId).catch(() => ({}));
  // The tracks took a moment: the person may have chosen otherwise since, and
  // the last choice wins.
  if (deps.chosen() !== device.ref) return;
  const positionSec = press.over ? 0 : press.positionSec;
  const { itemId, title, code } = press;
  await startElsewhere(
    deps,
    device,
    { do: 'start', itemId, ...(positionSec === undefined ? {} : { positionSec }), ...tracks },
    { itemId, title, code, state: 'loading' },
  );
}

export interface HereDeps {
  /** Opens the player in this document; the call that takes it back. */
  open(path: string): (() => void) | null;
  /** The app's path on screen. */
  here(): string;
  heardAt(ref: string): number | null;
  now(): number;
}

/** What is said where a title didn't move here: this browser's reason, else
 *  that the device it was on doesn't answer. */
function saidHere(reason: StartReason, from: PlayingDevice, heardAt: number | null): StartSaid {
  const outcome: StartSaid['outcome'] =
    reason === 'not_now' ? 'no_answer' : reason === 'title_not_found' ? 'cannot_play' : reason;
  return { ref: from.ref, name: outcome === 'no_answer' ? from.name : 'This browser', outcome, heardAt };
}

/** The title of `from` moves to this browser: its player opens in this
 *  document and takes over, as for a `start` (lib/deviceStart.ts), without an
 *  ask. Where nothing comes of it the page is as before. */
export function moveHere(deps: HereDeps, from: PlayingDevice): Promise<void> {
  return oneHere(async () => {
    dismissStart();
    const ask = moveAsk(from, deps.now());
    const order = new StartOrder(
      {
        itemId: ask.itemId,
        extraId: ask.extraId ?? null,
        positionSec: ask.positionSec ?? null,
        audio: ask.audio ?? null,
        ...(ask.subtitle !== undefined ? { subtitle: ask.subtitle } : {}),
        paused: ask.paused === true,
        session: ask.session ?? null,
        from: from.name,
        local: true,
      },
      deps.now() + START_WAIT_MS,
    );
    putOrder(order);
    const path = playerPath(ask.itemId, ask.extraId ?? null);
    const back = deps.open(path);
    if (!back) order.fail('not_now');
    const result = await order.result;
    // Where the person has stepped away already, there is nothing to say.
    if (result.done || (back && deps.here() !== path)) return;
    back?.();
    say(saidHere(result.reason, from, deps.heardAt(from.ref)));
  });
}
