// The audio a start asks for, among the tracks this player has
// (spec/chino/casting.md 14.7.6): the track of that name; its stereo twin,
// the one in the same group; a track of the same language; else this
// device's own choice. A track it doesn't have is never a reason to refuse.
// A name is the folder of the track's playlist (`rendition`).
//
// Pure: startTracks.test.ts runs it under node --test.

import type { TrackInfo } from './trackMenus.ts';

/** The one of `tracks` to play, by its index; null: this device's own
 *  choice. `wider` is /play/info as a browser that decodes E-AC-3 gets it, in
 *  which a 5.1 track this one has no name for stands beside its twin; null
 *  where it wasn't asked. */
export function startAudio(tracks: readonly TrackInfo[], name: string, wider: readonly TrackInfo[] | null = null): number | null {
  const named = tracks.find((t) => t.rendition === name);
  if (named) return named.index;
  const all = wider ?? tracks;
  const asked = all.find((t) => t.rendition === name);
  if (!asked) return null;
  if (asked.group !== undefined) {
    const twins = all.filter((t) => t.group === asked.group && t !== asked && (t.channels ?? 0) <= 2);
    const twin = tracks.find((t) => t.rendition !== undefined && twins.some((w) => w.rendition === t.rendition));
    if (twin) return twin.index;
  }
  return tracks.find((t) => !!asked.language && t.language === asked.language)?.index ?? null;
}

/** The caps a second /play/info is asked with, to learn a name's group. */
export function withEac3(caps: string): string {
  const all = caps.split(',').filter(Boolean);
  return all.includes('eac3') ? caps : [...all, 'eac3'].join(',');
}
