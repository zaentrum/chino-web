// Which answer of /play/info picks the audio a title plays (docs/chino,
// subtitles: what switches on by itself - "A pick in the panel lasts for
// what is playing now"). The player asks /play/info more than once while a
// title plays: again whenever the sign-in is renewed, every few minutes,
// and again for other caps, when the source is built afresh from another
// master. The audio to start on - the Settings preference, else the file's
// default - is picked on a title's first answer, and once more on the first
// answer for other caps, whose tracks may be others. An answer for the same
// title and caps brings the facts shown - the length, the tracks - and
// never a pick. And once the person picked in the audio menu, no answer
// picks: the audio is theirs until the title ends. Pure: audioPick.test.ts
// runs it under node --test.

import { normalizeLang } from './languages.ts';

/** What the audio to start on was last picked for, and whether the person
 *  has picked since. */
export interface AudioPick {
  /** The title; null before its first answer. */
  title: string | null;
  /** The caps that answer was asked with: what its source is built for. */
  caps: string | null;
  /** The person picked in the audio menu. */
  byPerson: boolean;
}

/** Before a title's first answer. */
export const NO_AUDIO_PICK: AudioPick = { title: null, caps: null, byPerson: false };

/**
 * Whether an answer of /play/info, asked for `title` with `caps`, picks the
 * audio to start on: a title's first answer does, and the first for other
 * caps - unless the person has picked for this title. An answer for the
 * title and caps the audio was picked for does not: a renewed sign-in asks
 * for the same again.
 */
export function answerPicksAudio(pick: AudioPick, title: string, caps: string): boolean {
  if (pick.title !== title) return true;
  if (pick.byPerson) return false;
  return pick.caps !== caps;
}

/** The player picked the audio to start on, on the answer for `title` and
 *  `caps`: a new title's pick is the player's again. */
export function playerPicked(title: string, caps: string): AudioPick {
  return { title, caps, byPerson: false };
}

/** The person picked in the audio menu - the track that plays already too:
 *  theirs for the rest of the title. */
export function personPicked(pick: AudioPick): AudioPick {
  return pick.byPerson ? pick : { ...pick, byPerson: true };
}

/** A track of /play/info's audio_tracks, as far as the pick reads one. */
export interface AudioTrackFacts {
  index: number;
  language?: string;
  default?: boolean;
  /** In the title's original language (docs/chino, subtitles 12.C10). */
  original?: boolean;
}

/**
 * The track a title starts on, by the audio setting `pref`: 'orig', a track
 * in the title's original language, the file's default among several; a
 * language, its first track. Else the file's default; null where there is
 * none, which leaves the first.
 */
export function startingTrack(tracks: readonly AudioTrackFacts[], pref: string): number | null {
  let match: AudioTrackFacts | undefined;
  if (pref === 'orig') {
    const marked = tracks.filter((t) => t.original === true);
    match = marked.find((t) => t.default) ?? marked[0];
  } else if (pref) {
    // Codes compared as languages: a track tagged "ger" is the "de" the
    // setting names.
    const want = normalizeLang(pref);
    match = tracks.find((t) => want !== '' && normalizeLang(t.language) === want);
  }
  return (match ?? tracks.find((t) => t.default))?.index ?? null;
}
