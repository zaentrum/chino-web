import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from 'react-oidc-context';
import { accountSettings, wireLanguage, type AccountView, type Field } from '../lib/accountSettings';
import { DEFAULT_SETTINGS, SETTINGS_KEY, loadSettings, saveSetting, useSettings, type ChinoSettings } from '../lib/settings';
import { AUDIO_ORIGINAL } from '../lib/settingsLanguages';
import { firstSubtitleLanguage } from '../lib/subtitles';
import { subjectOf } from '../lib/streamTokenCache';
import { playbackSettingsOffered, refreshPlaybackSettingsFlag } from '../lib/runtimeConfig';
import { tabMayWrite } from '../auth/tabAccount';

// The five playback settings in this tab: the account's where the server
// keeps them (lib/accountSettings.ts), else the device's (lib/settings.ts).

/** How long a request may take before the server counts as not reached. */
const REQUEST_BOUND_MS = 10_000;
/** How often a waiting change is tried again while the app stays open. */
export const RETRY_MS = 30_000;

/** The tab's bearer, as the provider last gave it to a screen. */
let bearer: string | null = null;

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

async function ask(token: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const abort = new AbortController();
  const bound = setTimeout(() => abort.abort(), REQUEST_BOUND_MS);
  try {
    const r = await fetch('/api/v1/me/settings', {
      method: body === undefined ? 'GET' : 'PATCH',
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: abort.signal,
    });
    // A refusal says which field in its body.
    return { status: r.status, body: r.ok || r.status === 400 ? await r.json().catch(() => null) : null };
  } finally {
    clearTimeout(bound);
  }
}

/** A value of chino-api's as the device holds it: the audio's "original" has
 *  its own word there. */
function onDevice<V>(value: V): V | typeof AUDIO_ORIGINAL {
  return value === 'original' ? AUDIO_ORIGINAL : value;
}

const store = accountSettings({
  offered: playbackSettingsOffered,
  bearer: () => bearer,
  mayWrite: (b) => tabMayWrite(b),
  get: (b) => ask(b),
  patch: ask,
  local: typeof window === 'undefined' ? null : localStore(),
  deviceKept: () => localStore()?.getItem(SETTINGS_KEY) ?? null,
  keepOnDevice: (field, value) => saveSetting(field, onDevice(value)),
  askFlag: refreshPlaybackSettingsFlag,
});

// Another tab of this browser changed or read them, or its account left.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => store.heard(e.key, e.newValue));
}

/** The settings as the app goes by them: the account's `view`, else the
 *  device's. `serverLanguages` are the server's subtitle languages, null
 *  while not known: the first subtitle language goes by them. */
function settingsOf(device: ChinoSettings, view: AccountView | null, serverLanguages: readonly string[] | null): ChinoSettings {
  if (!view) return device;
  const c = view.chosen;
  const audio = c.audio_language ?? 'original';
  const browser = typeof navigator === 'undefined' ? null : navigator.languages?.[0] ?? navigator.language ?? null;
  return {
    binge: {
      enabled: device.binge.enabled,
      autoSkipIntro: c.auto_skip_intro ?? DEFAULT_SETTINGS.binge.autoSkipIntro,
      autoPlayNext: c.auto_play_next ?? DEFAULT_SETTINGS.binge.autoPlayNext,
      countdownSec: c.countdown_seconds ?? DEFAULT_SETTINGS.binge.countdownSec,
    },
    audio: { preferredLang: onDevice(audio) },
    subtitles: { preferredLang: c.subtitle_language ?? firstSubtitleLanguage(browser, serverLanguages) },
  };
}

/** A setting's value as the app holds it, by the field chino-api keeps it in. */
export interface SettingValues {
  audio_language: string;
  subtitle_language: string;
  auto_skip_intro: boolean;
  auto_play_next: boolean;
  countdown_seconds: number;
}

/** A person's change of one setting, `value` as the app holds it: the
 *  account's, else the device's - also where the account signed out in
 *  another tab, so that a press always shows. */
export function changeSetting<F extends Field>(field: F, value: SettingValues[F]): void {
  const sent =
    field === 'audio_language' || field === 'subtitle_language' ? wireLanguage(value, field) : (value as boolean | number);
  // A value that names no language is not the account's to keep.
  if (sent !== null && store.change(field, sent as never)) return;
  if (sent === null && playbackSettingsOffered()) return;
  saveSetting(field, value);
}

/** The settings as they are now, held: what a title that starts goes by to
 *  its end, whatever is read or changed meanwhile. The first subtitle
 *  language goes by the server's languages, given once known or not. */
export function holdSettings(): (serverLanguages: readonly string[] | null) => ChinoSettings {
  const device = loadSettings();
  const view = store.view();
  return (serverLanguages) => settingsOf(device, view, serverLanguages);
}

export function usePlaybackSettings(serverLanguages: readonly string[] | null): {
  settings: ChinoSettings;
  /** The fields the server refused to change, with why. */
  refused: AccountView['refused'];
} {
  const auth = useAuth();
  bearer = auth.user?.access_token ?? null;
  const [device] = useSettings();
  const view = useSyncExternalStore(store.subscribe, store.view);
  return { settings: settingsOf(device, view, serverLanguages), refused: view?.refused ?? {} };
}

/** Reads the account's settings again, as settings open. */
export function useReadPlaybackSettings(): void {
  const auth = useAuth();
  const token = auth.user?.access_token ?? null;
  bearer = token;
  useEffect(() => {
    if (token) void store.read();
    // A renewed bearer asks nothing new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!token]);
}

/**
 * The app's part, once over all its screens: the account's settings are read
 * as it starts, as an account signs in (the app loads anew for it) and as the
 * app comes back to the front; a change that waits is tried again as the
 * connection returns and every RETRY_MS.
 */
export function usePlaybackSettingsSync(): void {
  useReadPlaybackSettings();
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible') void store.read();
    };
    const retry = () => {
      if (store.waiting()) void store.read();
    };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', retry);
    const every = window.setInterval(retry, RETRY_MS);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', retry);
      window.clearInterval(every);
    };
  }, []);
}

/** The account of `accessToken` leaves this browser - signed out, or
 *  `deleted`: its copy goes, in every tab, what waits among it. */
export function forgetPlaybackSettings(accessToken: string | null | undefined, deleted = false): void {
  store.forget(subjectOf(accessToken), deleted);
}

/** usePlaybackSettingsSync where the app has no screen of its own for it. */
export function PlaybackSettingsSync(): null {
  usePlaybackSettingsSync();
  return null;
}
