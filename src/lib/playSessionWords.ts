// What a player says when an account's limits refuse a stream, or end one
// (spec/chino/errors.md, When an account's limits refuse, 17.17 Words). Pure:
// playSessionWords.test.ts runs it under node --test.

import { failureCase, failureReason } from './loadFailure.ts';

/** The screen in the player's place: its title. */
export const STREAM_STOPPED = 'this stream was stopped';

/**
 * Who stopped it. '' where the chapter has no sentence that is true: another
 * tab of this browser took the stream, which is no other device.
 */
export function stoppedSentence(s: { by: 'admin' | 'self'; name?: string; here: boolean }): string {
  if (s.by === 'admin') {
    return s.name ? `${s.name}, an admin of this server, stopped it.` : 'An admin of this server stopped it.';
  }
  return s.here ? '' : 'It was stopped from another device of this account.';
}

/** The dialog before a title the account may not start yet. */
export const PLAYING_ELSEWHERE = 'playing elsewhere';
export const STOP_STREAM = 'stop';
export const CANCEL = 'cancel';
export const COULDNT_STOP = "Couldn't stop that stream.";

export function elsewhereSentence(maxStreams: number): string {
  if (maxStreams <= 1) return 'This account plays on 1 device at a time, and it is playing.';
  const all = maxStreams === 2 ? 'both are' : `all ${maxStreams} are`;
  return `This account plays on ${maxStreams} devices at once, and ${all} playing.`;
}

/** "since 18:42", "paused since 18:42"; '' for a time that can't be read. */
export function sinceWords(startedAt: string | undefined, state: string | undefined): string {
  const at = startedAt ? new Date(startedAt) : null;
  if (!at || Number.isNaN(at.getTime())) return '';
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return `${state === 'paused' ? 'paused since' : 'since'} ${time}`;
}

/** The banner of a stream that couldn't be stopped: the action, then why. */
export function couldntStop(status: number | null): string {
  const why = failureReason(failureCase(status, 'list'));
  return why ? `${COULDNT_STOP} ${why}` : COULDNT_STOP;
}
