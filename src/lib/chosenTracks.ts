// The audio and the subtitles this browser would take for a title, by their
// names, for a `start` on the chosen device (spec/chino/casting.md 14.7.3).
// What has no name a server takes is left out: the other device's own choice.
// No React: chosenTracks.test.ts runs it under node --test.

import { startingTrack } from './audioPick.ts';
import { fittingName, subtitleName } from './deviceAsks.ts';
import { autoSubtitle, subtitleEntries, subtitleMenu, subtitleOn } from './subtitles.ts';
import { mergeSubtitles, webSidecars, type SubtitlesResponse, type TrackInfo } from './trackMenus.ts';

export interface ChosenTracks {
  audio?: string;
  subtitle?: string | null;
}

export interface TrackSources {
  /** /play/info's answer; null where it wasn't read. */
  info: { audio_tracks?: TrackInfo[]; subtitle_tracks?: TrackInfo[] } | null;
  /** /subtitles' answer; null where it wasn't read. */
  sidecars: SubtitlesResponse | null;
  settings: { audio: { preferredLang: string }; subtitles: { preferredLang: string } };
  /** The server's subtitle languages. */
  serverLanguages: readonly string[];
  browserLang: string | null;
}

export function chosenTracks(itemId: string, from: TrackSources): ChosenTracks {
  const { info, sidecars, settings } = from;
  if (!info) return {};
  const tracks = info.audio_tracks ?? [];
  const index = startingTrack(tracks, settings.audio.preferredLang);
  const track = tracks.find((t) => t.index === index) ?? tracks[0];
  const audio = fittingName(track?.rendition);
  const chosen: ChosenTracks = audio === undefined ? {} : { audio };
  if (!sidecars) return chosen;
  // The pass matters to where the cues are read from, not to their names.
  const subtitles = mergeSubtitles(itemId, info.subtitle_tracks, webSidecars(sidecars.subtitles ?? []), '-');
  const menu = subtitleMenu(subtitleEntries(subtitles), {
    preferred: settings.subtitles.preferredLang,
    audio: settings.audio.preferredLang,
    device: from.browserLang,
    serverLanguages: from.serverLanguages,
    on: null,
  });
  const own = autoSubtitle(menu, { audioLang: track?.language, subtitlePref: settings.subtitles.preferredLang });
  const on = subtitleOn(menu, own, track?.language);
  if (on === null) return { ...chosen, subtitle: null };
  const subtitle = fittingName(subtitleName(on));
  return subtitle === undefined ? chosen : { ...chosen, subtitle };
}
