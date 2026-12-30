// What the full controls of another of the person's devices show of what it
// says (spec/chino/casting.md 14.7.4, 14.9, 14.10). No React:
// deviceControls.test.ts runs it under node --test.

import { progress, type PlayingDevice } from './deviceBar.ts';
import { fittingName, subtitleId, subtitleName } from './deviceAsks.ts';
import type { Heard } from './deviceRemote.ts';
import type { Device, Playing } from './devices.ts';
import { menuEntries, offersSubtitles, type SubtitleMenu, type SubtitleSource } from './subtitles.ts';
import { audioRows, type AudioRow, type TrackInfo } from './trackMenus.ts';

/** An answer of the device to an ask, as it says where it is. It holds until
 *  the device is next heard of (`heardAt`). */
export interface Told {
  positionSec: number;
  state: string | undefined;
  heardAt: number;
  /** When it came. */
  at: number;
}

/** The title an ask or a drag is tied to: an extra is another than its film. */
export function titleOf(playing: Playing): string | undefined {
  return playing.extraId ?? playing.itemId ?? undefined;
}

/** What a device last said, for what waits to be asked of it
 *  (lib/deviceRemote.ts); one that is not among the devices any more can't be
 *  asked. */
export function heardOf(d: Device | undefined): Heard {
  const playing = d?.playing;
  return {
    title: playing ? titleOf(playing) : undefined,
    state: playing?.state,
    muted: playing?.muted === true,
    connected: d?.connected === true,
  };
}

/** Where the title is, in seconds, and how long it is; null where the device
 *  says neither. */
export function placeOf(d: PlayingDevice, told: Told | null, now: number): { at: number; length: number } | null {
  const length = d.playing.durationSec;
  const counted = progress(d, now);
  if (typeof length !== 'number' || counted === null) return null;
  if (told && told.heardAt === d.heardAt) {
    const playing = (told.state ?? d.playing.state) === 'playing' && d.connected;
    const on = playing ? (Math.max(0, now - told.at) / 1000) * (d.playing.rate ?? 1) : 0;
    return { at: Math.max(0, Math.min(length, told.positionSec + on)), length };
  }
  return { at: counted * length, length };
}

/** The level (0 to 100) and whether it is mute; null where the device can't be
 *  asked, or says no level. */
export function volumeOf(d: PlayingDevice): { level: number; muted: boolean } | null {
  const level = d.playing.volume;
  if (!d.can.includes('volume') || typeof level !== 'number') return null;
  return { level: Math.max(0, Math.min(100, level)), muted: d.playing.muted === true };
}

/** The part that plays and can be skipped by name. */
export function skipOf(d: PlayingDevice): 'intro' | 'recap' | null {
  const part = d.playing.part;
  return d.can.includes('skip') && (part === 'intro' || part === 'recap') ? part : null;
}

/** "S01E03 · Alone in the Night", the code alone until the title is read; null
 *  for what is no episode. */
export function episodeLine(code: string | null | undefined, title: string): string | null {
  if (!code) return null;
  return title ? `${code} · ${title}` : code;
}

export interface AskedAudio extends AudioRow {
  /** The track's name in an ask. */
  name: string;
  /** Of a 5.1 track, the name of its stereo twin: the entry right after it,
   *  of the same group. */
  twin?: string;
}

/** The audio menu's rows that can be asked for: named as the player names
 *  them, and only those the server names a rendition of. None where fewer than
 *  two are left: there is nothing to choose. */
export function askedAudio(tracks: readonly TrackInfo[]): AskedAudio[] {
  const rows = audioRows(tracks);
  const asked = tracks.flatMap((t, i) => {
    const name = fittingName(t.rendition);
    if (name === undefined) return [];
    const next = tracks[i + 1];
    // Only within one group: a file that isn't packaged has none, and the
    // track after its 5.1 one may be a commentary.
    const twin =
      (t.channels ?? 0) > 2 && t.group && next?.group === t.group && next.language === t.language && (next.channels ?? 0) <= 2
        ? fittingName(next.rendition)
        : undefined;
    return [{ ...rows[i], name, ...(twin !== undefined ? { twin } : {}) }];
  });
  return asked.length < 2 ? [] : asked;
}

/** The subtitles menu with the rows that can be asked for; null where the
 *  player would offer no menu. */
export function askedSubtitles<T extends SubtitleSource>(menu: SubtitleMenu<T>, audioTracks: number): SubtitleMenu<T> | null {
  const named = (e: T) => fittingName(subtitleName(e.id)) !== undefined;
  const rows = { top: menu.top.filter(named), more: menu.more.filter(named), parts: menu.parts };
  return offersSubtitles(rows, audioTracks) ? rows : null;
}

/** What is marked for the subtitle the device says it shows: its row, "off"
 *  (null) for none and for foreign-language parts, which are no row, or
 *  nothing where it says none of these. */
export function markedSubtitle(menu: SubtitleMenu, said: string | null | undefined): string | null | undefined {
  if (said === null) return null;
  if (said === undefined) return undefined;
  const id = subtitleId(said);
  if (menuEntries(menu).some((e) => e.id === id)) return id;
  return menu.parts.some((e) => e.id === id) ? null : undefined;
}
