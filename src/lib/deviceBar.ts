// What the bar and the list say of a person's other devices
// (spec/chino/casting.md 14.7.1 to 14.7.3, 14.7.11, 14.10): which device the
// bar is about, the order of the rows, what its button does, and what a press
// that did nothing says. No React: deviceBar.test.ts runs it under node
// --test.

import type { Device, Playing } from './devices.ts';

export type PlayingDevice = Device & { playing: Playing };

export const plays = (d: Device): d is PlayingDevice => !!d.playing;

const began = (d: PlayingDevice) => Date.parse(d.playing.startedAt ?? '') || 0;

/** The device the bar is about: the one the person chose while it plays, else
 *  the one that began last. null: no bar. */
export function barDevice(devices: readonly Device[], chosen: string | null): PlayingDevice | null {
  const playing = devices.filter(plays);
  return (
    playing.find((d) => d.ref === chosen) ??
    playing.reduce<PlayingDevice | null>((last, d) => (!last || began(d) > began(last) ? d : last), null)
  );
}

// As a list of names is read: capitals don't come first.
const byName = (a: Device, b: Device) => a.name.localeCompare(b.name) || a.ref.localeCompare(b.ref);

/** The other devices as the list has them under this browser's row: the one
 *  the bar is about, then the others by name. */
export function listOrder(devices: readonly Device[], bar: string | null): Device[] {
  return [...devices].sort((a, b) => Number(b.ref === bar) - Number(a.ref === bar) || byName(a, b));
}

export type StateWord = 'playing' | 'paused' | 'loading' | 'no connection';

export function stateWord(d: PlayingDevice): StateWord {
  if (!d.connected) return 'no connection';
  if (d.playing.state === 'paused') return 'paused';
  return d.playing.state === 'playing' ? 'playing' : 'loading';
}

/** A title as the bar and the list write it, an episode's with its code; null
 *  where the server names none. */
export function titleLine(p: Playing): string | null {
  if (!p.title) return null;
  return p.code ? `${p.title} — ${p.code}` : p.title;
}

/** How far into the title the device is at `now`, from 0 to 1; null where its
 *  place or its length isn't said. A position was `ageMs` old as it was told,
 *  at `heardAt`, and a title that plays has gone on since; with no connection
 *  to the device the line stands where that word left it. */
export function progress(d: PlayingDevice, now: number): number | null {
  const { positionSec, durationSec, ageMs, rate, state } = d.playing;
  if (typeof positionSec !== 'number' || typeof durationSec !== 'number' || !(durationSec > 0)) return null;
  const since = d.connected ? Math.max(0, now - d.heardAt) : 0;
  const on = state === 'playing' ? ((ageMs ?? 0) + since) / 1000 : 0;
  return Math.max(0, Math.min(1, (positionSec + on * (rate ?? 1)) / durationSec));
}

/** The bar's one button: play where the title is paused, else pause; `can` is
 *  whether that press can be made. */
export function pressOf(d: PlayingDevice): { do: 'play' | 'pause'; can: boolean } {
  const act = d.playing.state === 'paused' ? 'play' : 'pause';
  return { do: act, can: d.connected && d.can.includes(act) };
}

/** What a press that did nothing says; `silent`: nothing, the bar goes on
 *  saying what the device last reported. */
export type AskOutcome = 'done' | 'silent' | 'no_answer' | 'cannot_play' | 'needs_click' | 'too_many_streams';

/** A `start` that is refused or not answered always says something (14.7.11). */
export function startOutcomeOf(status: number, reason: unknown): Exclude<AskOutcome, 'silent'> {
  if (status >= 200 && status < 300) return 'done';
  if (status !== 409) return 'no_answer';
  if (reason === 'needs_click' || reason === 'too_many_streams') return reason;
  return reason === 'cannot_play' || reason === 'title_not_found' ? 'cannot_play' : 'no_answer';
}

export function outcomeOf(status: number, reason: unknown): AskOutcome {
  if (status >= 200 && status < 300) return 'done';
  if (status === 409) return reason === 'cannot_play' || reason === 'needs_click' ? reason : 'silent';
  return status === 429 ? 'silent' : 'no_answer';
}
