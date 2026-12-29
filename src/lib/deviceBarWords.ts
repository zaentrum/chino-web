// The words of the bar and the list of a person's other devices
// (spec/chino/casting.md 14.10). A device's name comes from the network, as
// people named it, and is never re-cased. Pure: deviceBar.test.ts runs it
// under node --test.

import type { AskOutcome, StateWord } from './deviceBar.ts';

export const DEVICE_WORDS = {
  devices: 'devices',
  thisBrowser: 'this browser',
  play: 'play',
  pause: 'pause',
  dismiss: 'dismiss',
  unnamed: 'the device',
} as const;

/** A device's name as its row and the bar write it. */
export const nameOf = (name: string): string => (name.trim() ? name : DEVICE_WORDS.unnamed);

/** The bar's line under the title. */
export function barLine(word: StateWord, name: string): string {
  return `${word} ${word === 'no connection' ? 'to' : 'on'} ${nameOf(name)}`;
}

/** What a press that did nothing says, over the bar. */
export function askNotice(outcome: Exclude<AskOutcome, 'done' | 'silent'>, name: string): string {
  const device = name.trim() ? name : 'The device';
  if (outcome === 'cannot_play') return `${device} can't play this title.`;
  if (outcome === 'needs_click') return `${device} needs a click first.`;
  return `${device} doesn't answer.`;
}
