// The audio and the subtitles picked for a title, kept by the server with its
// resume point (spec/chino/playback.md 11.C56): what a progress save carries,
// and which track of the title a kept pick names. By language and kind, never
// by index, name or label. Pure: trackPicks.test.ts runs it under
// node --test.

import { languageTag } from './languages.ts';
import { sameLanguage } from './subtitles.ts';

export interface AudioPickTracks {
  language: string;
  commentary: boolean;
  described: boolean;
}

export type SubtitlePickTracks =
  | { language: 'off' }
  | { language: string; sdh: boolean; forced: boolean; commentary: boolean };

/** The `tracks` of the progress answer and save: each member is left out
 *  where there is no pick of it. */
export interface TrackPicks {
  audio?: AudioPickTracks;
  subtitle?: SubtitlePickTracks;
}

export interface AudioPickable {
  index: number;
  language?: string;
  commentary?: boolean;
  described?: boolean;
}

export interface SubtitlePickable {
  id: string;
  lang: string;
  /** Its language with the script or region its title gives (subtitles.ts
   *  subtitleEntries). */
  tag: string;
  title?: string;
  sdh: boolean;
  forced: boolean;
}

// Tags that name no one language but say more than "unknown".
const NOT_ONE = /^(zxx|mul|mis)\b/i;

/** A track's language as a pick names it, audio and subtitles alike: the
 *  shortest tag, with the script or region the track's tag names ("de" for
 *  "ger", "pt-BR"); "und" for none. */
function pickLanguage(code: string | undefined): string {
  return languageTag(code) || NOT_ONE.exec(code?.trim() ?? '')?.[1].toLowerCase() || 'und';
}

/** Of the tracks of the pick's kind, the first with its very tag, else the
 *  first of its language: a tag without a script or region takes one with,
 *  two that name different ones do not match. */
function ofLanguage<T>(tracks: readonly T[], language: (t: T) => string, want: string): T | undefined {
  return (
    tracks.find((t) => language(t).toLowerCase() === want.toLowerCase()) ??
    tracks.find((t) => sameLanguage(want, language(t)))
  );
}

export function audioPickOf(track: AudioPickable): AudioPickTracks {
  return { language: pickLanguage(track.language), commentary: !!track.commentary, described: !!track.described };
}

// A subtitle says it is a commentary by its title alone.
const commentary = (title: string | undefined) => /\bcommentary\b/i.test(title ?? '');

/** The pick of `track`; null is "off". */
export function subtitlePickOf(track: SubtitlePickable | null): SubtitlePickTracks {
  if (!track) return { language: 'off' };
  return {
    language: pickLanguage(track.tag || track.lang),
    sdh: track.sdh,
    forced: track.forced,
    commentary: commentary(track.title),
  };
}

/** The first of the title's audio tracks that is the pick's language and
 *  kind: of a 5.1 track and its stereo twin the one listed first, the one a
 *  title of that language starts on (11.14.1). null where it has none. */
export function pickedAudio(tracks: readonly AudioPickable[], pick: AudioPickTracks): number | null {
  const kind = tracks.filter((t) => !!t.commentary === pick.commentary && !!t.described === pick.described);
  return ofLanguage(kind, (t) => audioPickOf(t).language, pickLanguage(pick.language))?.index ?? null;
}

/** The subtitle of the menu that is the pick's language and kind, one of the
 *  very same tag first. null where the menu has none; "off" is not
 *  looked for here. */
export function pickedSubtitle(entries: readonly SubtitlePickable[], pick: SubtitlePickTracks): string | null {
  if (!('sdh' in pick)) return null;
  const kind = entries.filter(
    (e) => e.sdh === pick.sdh && e.forced === pick.forced && commentary(e.title) === pick.commentary,
  );
  return ofLanguage(kind, (e) => pickLanguage(e.tag || e.lang), pickLanguage(pick.language))?.id ?? null;
}

/** The `tracks` of a progress answer, as far as it can be read; null for none
 *  (an older server). */
export function readTrackPicks(raw: unknown): TrackPicks | null {
  const member = (v: unknown) =>
    typeof v === 'object' && v !== null && typeof (v as { language?: unknown }).language === 'string'
      ? (v as Record<string, unknown> & { language: string })
      : null;
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as { audio?: unknown; subtitle?: unknown };
  const audio = member(r.audio);
  const subtitle = member(r.subtitle);
  const out: TrackPicks = {};
  if (audio) out.audio = { language: audio.language, commentary: audio.commentary === true, described: audio.described === true };
  if (subtitle) {
    out.subtitle =
      subtitle.language === 'off'
        ? { language: 'off' }
        : {
            language: subtitle.language,
            sdh: subtitle.sdh === true,
            forced: subtitle.forced === true,
            commentary: subtitle.commentary === true,
          };
  }
  return audio || subtitle ? out : null;
}
