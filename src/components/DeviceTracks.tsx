import { useLayoutEffect, useRef } from 'react';
import { DEVICE_WORDS } from '../lib/deviceBarWords';
import type { AskedAudio } from '../lib/deviceControls';
import type { SubtitleEntry, SubtitleMenu, SubtitleSource } from '../lib/subtitles';
import { AudioChoices, SubtitleChoices } from './TrackMenus';

// "audio and subtitles" of the full controls (spec/chino/casting.md 14.7.4):
// one panel with the player's two menus in it, over its button on a computer,
// a sheet at the foot of a phone. It stays open after a pick: the mark moves
// once the device says it has the track.

export default function DeviceTracks<T extends SubtitleSource>({
  audio,
  playing,
  subtitles,
  on,
  askedAudio,
  askedSubtitle,
  disabled,
  onAudio,
  onSubtitle,
  onClose,
}: {
  audio: readonly AskedAudio[];
  /** The name of the track the device says it plays. */
  playing: string | null | undefined;
  subtitles: SubtitleMenu<T> | null;
  on: string | null | undefined;
  /** The name of the audio track whose pick waits for an answer. */
  askedAudio: string | undefined;
  askedSubtitle: string | null | undefined;
  disabled: boolean;
  onAudio: (row: AskedAudio) => void;
  onSubtitle: (entry: SubtitleEntry<T> | null) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => panel.current?.focus(), []);
  return (
    <>
      <div aria-hidden data-device-beside onClick={onClose} className="cc-veil" />
      <div ref={panel} className="cc-panel" role="dialog" aria-label={DEVICE_WORDS.tracks} tabIndex={-1}>
        <fieldset className="cc-panel-menus" disabled={disabled}>
          {audio.length > 0 && (
            <div role="menu" aria-label="audio" className="cc-panel-audio">
              <AudioChoices
                rows={audio}
                picked={(index) => audio.some((r) => r.index === index && r.name === playing)}
                busy={(index) => audio.some((r) => r.index === index && r.name === askedAudio)}
                onPick={(index) => {
                  const row = audio.find((r) => r.index === index);
                  if (row) onAudio(row);
                }}
              />
            </div>
          )}
          {subtitles && (
            <div role="menu" aria-label="subtitles" className="cc-panel-subtitles">
              <SubtitleChoices menu={subtitles} on={on} busy={askedSubtitle} onPick={onSubtitle} listClass="cc-panel-list" />
            </div>
          )}
        </fieldset>
      </div>
    </>
  );
}
