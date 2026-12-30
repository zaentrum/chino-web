// The words of the bar, the list and the full controls of a person's other
// devices (spec/chino/casting.md 14.10). A device's name comes from the
// network, as people named it, and is never re-cased. Pure: deviceBar.test.ts
// runs it under node --test.

import type { AskOutcome, StateWord } from './deviceBar.ts';

export const DEVICE_WORDS = {
  devices: 'devices',
  thisBrowser: 'this browser',
  play: 'play',
  pause: 'pause',
  dismiss: 'dismiss',
  unnamed: 'the device',
  // The full controls (14.7.4).
  close: 'close',
  previousEpisode: 'previous episode',
  back: 'back 10 seconds',
  forward: 'forward 10 seconds',
  nextEpisode: 'next episode',
  skipIntro: 'skip intro',
  skipRecap: 'skip recap',
  position: 'position',
  tracks: 'audio and subtitles',
  mute: 'mute',
  volume: 'volume',
  stop: 'stop',
} as const;

/** The mute button's name: the level with it, "volume, 80%". */
export const volumeName = (percent: number): string => `${DEVICE_WORDS.volume}, ${percent}%`;

/** A device's name as its row and the bar write it. */
export const nameOf = (name: string): string => (name.trim() ? name : DEVICE_WORDS.unnamed);

/** The bar's line under the title; `ready`: chosen, with nothing playing. */
export function barLine(word: StateWord | 'ready', name: string): string {
  return `${word} ${word === 'no connection' ? 'to' : 'on'} ${nameOf(name)}`;
}

/** What a press that did nothing says, over the bar. */
export function askNotice(outcome: Exclude<AskOutcome, 'done' | 'silent'>, name: string): string {
  const device = name.trim() ? name : 'The device';
  if (outcome === 'cannot_play') return `${device} can't play this title.`;
  if (outcome === 'needs_click') return `${device} needs a click first.`;
  if (outcome === 'too_many_streams') return 'This account already plays on as many devices as it may.';
  return `${device} doesn't answer.`;
}
