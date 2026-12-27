import { useEffect, useState } from 'react';
import type { Field } from './accountSettings.ts';
import { BINGE_SESSION_PREFIX } from './accountData.ts';

/**
 * The playback settings as the app holds them, and what this device keeps of
 * them (localStorage `chino:settings:v1`): the settings themselves where the
 * server doesn't keep them with the account (lib/accountSettings.ts), one for
 * everyone who watches here.
 *
 * The binge block controls auto-skip behaviour during episode runs:
 *   - autoSkipIntro      flips on the "watching intro in N… skipping"
 *                        countdown when the player enters an intro
 *                        segment AND a binge continuation is detected
 *                        (the user already watched a different episode
 *                        of this series recently).
 *   - autoPlayNext       fires the next-episode auto-play when the
 *                        playhead enters credits and the chromaprint
 *                        pipeline identified a sibling episode.
 *   - countdownSec       how long each auto-skip / auto-play overlay
 *                        sits before firing. Capped at 15s.
 */
export interface ChinoSettings {
  binge: {
    enabled: boolean;
    autoSkipIntro: boolean;
    autoPlayNext: boolean;
    countdownSec: number;
  };
  subtitles: {
    preferredLang: string; // 'eng' / 'deu' / … / 'off'
  };
  // Default audio language. The player picks the closest matching
  // audio track on each item; 'orig' = the title's original language,
  // as /play/info marks its tracks. A manual switch in the audio menu
  // overrides for the current playback only — next item reverts to
  // this preference.
  audio: {
    preferredLang: string; // 'eng' / 'deu' / … / 'orig'
  };
}

export const DEFAULT_SETTINGS: ChinoSettings = {
  binge: {
    enabled: true,
    autoSkipIntro: true,
    autoPlayNext: true,
    countdownSec: 3,
  },
  subtitles: { preferredLang: 'eng' },
  audio: { preferredLang: 'eng' },
};

// The settings are this device's, whoever signs in, and stay when an
// account is deleted; the binge sessions are the account's viewing, and go
// with it (lib/accountData.ts).
export const SETTINGS_KEY = 'chino:settings:v1';
// How long an inter-episode pause still counts as a binge continuation:
// 6 hours, long enough to cover a dinner break, short enough that "I came
// back the next day" resets the auto-skip behaviour so the user sees the
// intro again.
export const BINGE_CONTINUATION_WINDOW_MS = 6 * 3600 * 1000;

/** The countdown's choices, in seconds: 1 to 15, 3 at first (docs/chino,
 *  settings 16.4.2; 16.C4). */
export const COUNTDOWN_MIN = 1;
export const COUNTDOWN_MAX = 15;
export const COUNTDOWN_CHOICES: readonly number[] = Array.from(
  { length: COUNTDOWN_MAX - COUNTDOWN_MIN + 1 },
  (_, i) => COUNTDOWN_MIN + i,
);

/** A countdown's name in its select: "3 s". */
export function countdownText(seconds: number): string {
  return `${seconds} s`;
}

/**
 * The countdown a stored value means, as the select shows it and the player
 * counts: a whole number of seconds from 1 to 15. One outside them - kept by
 * an older version, or by hand - is taken as the nearest end, and one that
 * is no number as the 3 seconds at first. Reading it writes nothing: the
 * stored value stays until the person picks another.
 */
export function countdownSeconds(stored: unknown): number {
  const n = typeof stored === 'number' ? stored : typeof stored === 'string' && stored.trim() !== '' ? Number(stored) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.binge.countdownSec;
  return Math.min(COUNTDOWN_MAX, Math.max(COUNTDOWN_MIN, Math.round(n)));
}

export function loadSettings(): ChinoSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    // autoSkipCredits was a toggle nothing read; a stored one is dropped.
    const { autoSkipCredits: _unused, ...binge } = parsed.binge ?? {};
    return {
      binge: { ...DEFAULT_SETTINGS.binge, ...binge, countdownSec: countdownSeconds(binge.countdownSec ?? DEFAULT_SETTINGS.binge.countdownSec) },
      subtitles: { ...DEFAULT_SETTINGS.subtitles, ...(parsed.subtitles ?? {}) },
      audio: { ...DEFAULT_SETTINGS.audio, ...(parsed.audio ?? {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: ChinoSettings) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(keptCountdown(s)));
    // Cross-tab + same-tab listeners pick this up.
    window.dispatchEvent(new CustomEvent('chino:settings-changed'));
  } catch {
    /* quota / private mode — ignore */
  }
}

/** The settings to keep, with the stored countdown as it was where the
 *  person didn't pick another: a stored value outside 1 to 15 is shown and
 *  counted as the nearest end (countdownSeconds), and stays as it was
 *  stored while another setting changes. */
function keptCountdown(s: ChinoSettings): ChinoSettings {
  try {
    const stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? 'null')?.binge?.countdownSec;
    if (stored !== undefined && stored !== s.binge.countdownSec && countdownSeconds(stored) === s.binge.countdownSec) {
      return { ...s, binge: { ...s.binge, countdownSec: stored } };
    }
  } catch {
    /* nothing readable stored - keep what is given */
  }
  return s;
}

/** Changes one setting on this device and leaves the others as they are
 *  stored now: another tab's change is not undone. */
export function saveSetting(field: Field, value: string | number | boolean) {
  const s = loadSettings();
  if (field === 'audio_language') saveSettings({ ...s, audio: { preferredLang: value as string } });
  else if (field === 'subtitle_language') saveSettings({ ...s, subtitles: { preferredLang: value as string } });
  else if (field === 'auto_skip_intro') saveSettings({ ...s, binge: { ...s.binge, autoSkipIntro: value as boolean } });
  else if (field === 'auto_play_next') saveSettings({ ...s, binge: { ...s.binge, autoPlayNext: value as boolean } });
  else saveSettings({ ...s, binge: { ...s.binge, countdownSec: value as number } });
}

/** Hook returning what this device keeps, as it is now. */
export function useSettings(): [ChinoSettings] {
  const [s, setS] = useState<ChinoSettings>(loadSettings);
  useEffect(() => {
    const onChange = () => setS(loadSettings());
    window.addEventListener('chino:settings-changed', onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener('chino:settings-changed', onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);
  return [s];
}

// ----------------------------------------------------------------------
// Binge-session tracking. One key per series; the value records the
// last episode the user played and when. isBingeContinuation() returns
// true iff the user is starting a DIFFERENT episode of the SAME series
// inside the inter-episode window.
// ----------------------------------------------------------------------

interface BingeSession {
  episodeId: string;
  ts: number;
}

export function recordEpisodePlay(seriesId: string | undefined, episodeId: string) {
  if (!seriesId || !episodeId || typeof window === 'undefined') return;
  try {
    const data: BingeSession = { episodeId, ts: Date.now() };
    window.localStorage.setItem(BINGE_SESSION_PREFIX + seriesId, JSON.stringify(data));
  } catch {
    /* ignore */
  }
}

export function isBingeContinuation(
  seriesId: string | undefined,
  episodeId: string,
): boolean {
  if (!seriesId || !episodeId || typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(BINGE_SESSION_PREFIX + seriesId);
    if (!raw) return false;
    const { episodeId: lastId, ts } = JSON.parse(raw) as BingeSession;
    if (lastId === episodeId) return false;
    if (Date.now() - ts > BINGE_CONTINUATION_WINDOW_MS) return false;
    return true;
  } catch {
    return false;
  }
}
