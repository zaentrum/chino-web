// The tracks of a title as its menus have them: the player's audio and
// subtitle menus, and the same two in the panel of the full controls
// (spec/chino/casting.md 14.7.4). What /play/info and /subtitles answer, the
// audio rows with their names, and the two sources of subtitles merged. Pure:
// trackMenus.test.ts runs it under node --test.

import { audioDetail, audioLabels } from './languages.ts';

/** A track as /play/info lists it. */
export interface TrackInfo {
  index: number;
  codec: string;
  language: string;
  title?: string;
  default?: boolean;
  forced?: boolean;
  channels?: number;
  /** For a client served the master's one audio group (caps with eac3:
   *  the 5.1 companions beside the stereo renditions), its GROUP-ID: a
   *  rendition of what plays, in its own codec and channels. */
  group?: string;
  /** An audio track in the title's original language (12.C10). */
  original?: boolean;
  /** An audio track that is a commentary, or describes the picture
   *  (11.C56); false where the server says neither. */
  commentary?: boolean;
  described?: boolean;
  /** The folder of the track's playlist beside the master: its name to the
   *  person's other devices. */
  rendition?: string;
}

export interface Subtitle {
  id: string;
  lang: string;
  url: string;
  default?: boolean;
  /** The track's own title (the catalog's label of a sidecar, the file's
   *  title of an embedded track), when it has one. */
  title?: string;
  forced?: boolean;
  // Renderer hint. webvtt/srt are loaded as a <track> and drawn by the
  // player (SubtitleOverlay); pgs goes through libpgs-js's canvas overlay.
  // Missing means a text track (backward compatibility with manager-api
  // builds that pre-date the format column being surfaced).
  format?: string;
  /** One of the original file's own streams, not a sidecar. */
  embedded?: boolean;
}

// A sidecar subtitle as /api/v1/items/<id>/subtitles lists it: the
// catalog's label is optional, and usually absent.
export interface SubtitlesResponse {
  subtitles: (Omit<Subtitle, 'title' | 'embedded'> & { label?: string })[];
}

/** One row of the audio menu. */
export interface AudioRow {
  index: number;
  language: string;
  label: string;
  /** Its codec and channels in words: "AAC · Stereo". */
  detail: string;
}

// The audio menu's rows, one per /play/info track: named by the language
// the track is tagged with ("German", "No dialogue" for zxx), by its title
// where it has none, and two of one language told apart by their titles
// (lib/languages.ts) - not by a title that only names the source's codec.
// A browser that decodes E-AC-3 is served the 5.1 companions in the one
// audio group, and /play/info lists each just before its stereo twin: it
// is a row of its own, "English 5.1" next to "English", and a pick plays
// that rendition (selectAudio). Only a rendition's channels are what
// plays: a source's track (no group) plays as stereo AAC on the fly,
// whatever channels the file has.
export function audioRows(tracks: readonly TrackInfo[]): AudioRow[] {
  // Beside each, its codec and its channels in words: "AAC · Stereo",
  // "EAC3 · 5.1" - never "2ch" (lib/languages.ts audioDetail).
  const details = tracks.map((t) => audioDetail(t.codec, t.channels));
  const labels = audioLabels(
    tracks.map((t, i) => ({ lang: t.language, name: t.title, detail: details[i], channels: t.group ? t.channels : undefined })),
  );
  return tracks.map((t, i) => ({ index: t.index, language: t.language, label: labels[i], detail: details[i] }));
}

// Subtitle formats no web player draws: the sidecars' and the file's own.
const NO_WEB_RENDERER = new Set(['vobsub', 'dvdsub', 'dvd_subtitle', 'dvb', 'dvbsub', 'dvb_subtitle', 'xsub']);
// ffmpeg can't transmux these to WebVTT — the encoder bails with "Subtitle
// encoding currently only possible from text to text or bitmap to bitmap"
// and chino-stream returns 502 on every fetch attempt. Filtering them out of
// the menu means the user never selects an unplayable track AND we never
// spam 502 retries during scrubbing.
const BITMAP_SUB_CODECS = new Set(['hdmv_pgs_subtitle', 'pgssub', 'dvd_subtitle', 'dvdsub', 'dvb_subtitle', 'dvbsub', 'xsub']);

/** The sidecars the menu takes of an answer: native <track> for text
 *  (webvtt/srt/missing format) and libpgs-js for PGS. A bitmap format with
 *  no web renderer would mount as a broken <track> (a silent cue-load
 *  failure), so it is left out. */
export function webSidecars(answer: SubtitlesResponse['subtitles']): Subtitle[] {
  return answer
    .filter((s) => !NO_WEB_RENDERER.has((s.format || '').toLowerCase()))
    .map(({ label, ...s }) => ({
      // `format` field flows through verbatim so the renderer hook can
      // route PGS to libpgs-js instead of a <track>.
      ...s,
      // The catalog's label, when it has one, is the track's title; the
      // menu names the track by its language (subtitles.ts subtitleEntries).
      title: label?.trim() || undefined,
    }));
}

/**
 * A title's two sources of subtitles as one list: the file's own streams
 * first, in the file's order, then the sidecars - of two that read the same
 * the menu shows the file's own (lib/subtitles.ts). Each entry gets a stable
 * id ('emb-N' for embedded, the sidecar's raw id otherwise).
 *
 * `pass` is what their addresses carry; null where there is none yet, and
 * then the file's own streams can't be asked for and are left out.
 */
export function mergeSubtitles(
  itemId: string,
  embedded: readonly TrackInfo[] | undefined,
  sidecars: readonly Subtitle[],
  pass: string | null,
): Subtitle[] {
  const out: Subtitle[] = [];
  if (embedded && pass !== null) {
    const enc = encodeURIComponent(pass);
    // No `t=`: under HLS the cues are on the title's own timeline, as
    // the media element's currentTime is, whatever rung is playing.
    for (const t of embedded) {
      if (BITMAP_SUB_CODECS.has((t.codec || '').toLowerCase())) continue;
      // A track without a stream index can't be addressed — skip it
      // instead of requesting /subtitles/undefined.vtt (seen as 400s
      // in the chino-stream access log).
      if (t.index == null) continue;
      out.push({
        id: `emb-${t.index}`,
        lang: t.language || 'und',
        title: t.title?.trim() || undefined,
        forced: t.forced,
        url: `/api/v1/items/${itemId}/play/subtitles/${t.index}.vtt?stream=${enc}`,
        default: t.default,
        embedded: true,
      });
    }
  }
  // Each sidecar with the STABLE ?stream= pass (not the rotating OIDC
  // bearer): the /play/subs route accepts it (StreamMiddleware), and a
  // stable URL means a silent OIDC renewal doesn't change
  // activePgsSub.url — so the libpgs renderer isn't recreated on an
  // already-transferred canvas (InvalidStateError) and a 15MB .sup isn't
  // re-downloaded every ~5 min. Same fix the TV/segments use. Added here,
  // not to the list read, so a list kept from an earlier read carries the
  // pass there is now.
  const stream = `stream=${encodeURIComponent(pass ?? '')}`;
  for (const s of sidecars) out.push({ ...s, url: `${s.url}${s.url.includes('?') ? '&' : '?'}${stream}` });
  return out;
}
