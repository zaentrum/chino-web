// A title started on another of the person's devices, or moved there
// (spec/chino/casting.md 14.7.3 and 14.7.7): one `start` out at a time over the
// whole page, in the device's one queue (lib/deviceLane.ts), and what is said
// where nothing came of it. A stop asked of that device ends it on this side.
// No React: deviceMove.test.ts runs it under node --test.

import type { AskOutcome } from './deviceBar.ts';
import { laneOf } from './deviceLane.ts';
import type { StartAsk } from './deviceSend.ts';
import type { Playing } from './devices.ts';

/** A start that is out. */
export interface Starting {
  ref: string;
  name: string;
  /** The title as the bar writes it meanwhile. */
  playing: Playing;
}

/** A start that came to nothing. */
export interface StartSaid {
  ref: string;
  name: string;
  outcome: Exclude<AskOutcome, 'done' | 'silent'>;
  /** When the device had last been heard of as this was said: a device that
   *  didn't answer and is heard of again takes it away. */
  heardAt: number | null;
}

export interface MoveDeps {
  send(ref: string, ask: StartAsk, giveUp: AbortSignal): Promise<AskOutcome>;
  /** The title is on the device now: the bar is about it from now on. */
  choose(ref: string): void;
  heardAt(ref: string): number | null;
}

export type Started = AskOutcome | 'given_up';

let starting: (Starting & { choose(): void }) | null = null;
let said: StartSaid | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export const startingNow = (): Starting | null => starting;
export const startSaid = (): StartSaid | null => said;

/** `hear` as a start begins or ends, and as what was said changes. */
export function onStarting(hear: () => void): () => void {
  listeners.add(hear);
  return () => void listeners.delete(hear);
}

/** What was said is taken away. */
export function dismissStart(): void {
  if (!said) return;
  said = null;
  tell();
}

export function say(next: StartSaid): void {
  said = next;
  tell();
}

/** This browser's player hands its title over: where that is the title being
 *  started elsewhere, the person has moved it there. Said before the player
 *  leaves, as the page it leaves to may load anew. */
export function handedOver(itemId: string): void {
  if (starting?.playing.itemId === itemId) starting.choose();
}

let movingHere = false;

/** Whether a start is under way, to another device or here: a second press on
 *  any row does nothing until it is answered. */
export const moveOut = (): boolean => !!starting || movingHere;

/** `run` moves a title here, where no start is under way. */
export async function oneHere(run: () => Promise<void>): Promise<void> {
  if (moveOut()) return;
  movingHere = true;
  try {
    await run();
  } finally {
    movingHere = false;
  }
}

/** Asks the device for a start; null where one is out already: then nothing is
 *  asked. */
export function startElsewhere(deps: MoveDeps, device: { ref: string; name: string }, ask: StartAsk, playing: Playing): Promise<Started> | null {
  if (moveOut()) return null;
  const { ref, name } = device;
  starting = { ref, name, playing, choose: () => deps.choose(ref) };
  said = null;
  tell();
  return new Promise((resolve) => {
    const lane = laneOf(ref);
    const abort = new AbortController();
    let release: (() => void) | null = null;
    let over = false;
    const end = (outcome: Started) => {
      if (over) return;
      over = true;
      unyield();
      lane.leave(turn);
      starting = null;
      if (outcome === 'done') deps.choose(ref);
      else if (outcome !== 'given_up' && outcome !== 'silent') said = { ref, name, outcome, heardAt: deps.heardAt(ref) };
      release?.();
      tell();
      resolve(outcome);
    };
    const unyield = lane.yields(() => {
      abort.abort();
      end('given_up');
    });
    const turn = () => {
      lane.leave(turn);
      release = lane.take();
      void deps.send(ref, ask, abort.signal).then(end, () => end('no_answer'));
    };
    if (lane.out) lane.wait(turn);
    else turn();
  });
}
