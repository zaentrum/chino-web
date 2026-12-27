// The settings page with the five playback settings kept with the account
// (docs/chino, settings 16.4.9; 16.C34), and on a server that keeps none.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TOKEN } from '../../test/auth';
import { pass, serve, setVisibility } from '../../test/server';

vi.mock('react-oidc-context', () => import('../../test/auth'));

const NOTHING = {
  language: null,
  watchlist_by_kind: false,
  home_rows_hidden: [],
  audio_language: null,
  subtitle_language: null,
  auto_skip_intro: null,
  auto_play_next: null,
  countdown_seconds: null,
};

let kept: Record<string, unknown>;
let asked: string[];
let bodies: string[];
let status: number;
/** What /api/config says now. */
let flag: boolean;
/** The body of a PATCH not answered 200. */
let problem: () => unknown;
let store: Map<string, string>;

/** The settings page with the app's part around it; each test gets the app's
 *  modules anew. */
async function settingsPage({ offered = true, device = '' } = {}) {
  flag = offered;
  asked = serve((method, path) => {
    if (path === '/api/config') return { body: { oidcEnabled: true, oidcIssuer: 'https://sign-in.example', features: flag ? { playback_settings: true } : {} } };
    if (path === '/api/v1/subtitles/languages') return { body: { languages: ['en', 'de'] } };
    if (path === '/api/v1/me/settings') {
      if (method === 'PATCH' && status !== 200) return { status, body: problem() };
      return { body: kept };
    }
    return undefined;
  });
  const served = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      bodies.push(String(init.body));
      if (status === 200) Object.assign(kept, JSON.parse(String(init.body)));
    }
    return served(input, init);
  });
  if (device) store.set('chino:settings:v1', device);
  const { loadRuntimeConfig } = await import('../../lib/runtimeConfig');
  const { PlaybackSettingsSync } = await import('../../hooks/usePlaybackSettings');
  const { SettingsPage } = await import('./SettingsPage');
  await loadRuntimeConfig();
  render(
    <>
      <PlaybackSettingsSync />
      <SettingsPage />
    </>,
  );
  await pass(10);
}

const box = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement;
const press = async (el: Element) => {
  await act(async () => void fireEvent.click(el));
  await pass(10);
};
const reads = () => asked.filter((a) => a === 'GET /api/v1/me/settings').length;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  kept = { ...NOTHING };
  bodies = [];
  status = 200;
  problem = () => ({ error: `${Object.keys(JSON.parse(bodies.at(-1)!))[0]}_invalid` });
  store = new Map([['oidc.user:https://sign-in.example:chino', JSON.stringify({ access_token: TOKEN })]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-CH']);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("first values: Original, the browser's language, both switches on, 3 s - and nothing sent", async () => {
  await settingsPage();
  expect(select('Audio').value).toBe('orig');
  expect(screen.getByRole('button', { name: 'German' }).className).toContain('bg-chino-accent');
  expect(box(/Auto-skip intros/).checked).toBe(true);
  expect(box(/Auto-play next/).checked).toBe(true);
  expect(select('Countdown').value).toBe('3');
  // The one that shows as set, pressed, is no change.
  await press(screen.getByRole('button', { name: 'German' }));
  expect(bodies).toEqual([]);
});

test('a change sends that field alone, in chino-api\'s words', async () => {
  await settingsPage();
  await press(box(/Auto-skip intros/));
  await act(async () => void fireEvent.change(select('Countdown'), { target: { value: '5' } }));
  await act(async () => void fireEvent.change(select('Audio'), { target: { value: 'fr' } }));
  await press(screen.getByRole('button', { name: 'off' }));
  expect(bodies).toEqual(['{"auto_skip_intro":false}', '{"countdown_seconds":5}', '{"audio_language":"fr"}', '{"subtitle_language":"off"}']);
  expect(box(/Auto-skip intros/).checked).toBe(false);
});

test('read on start, as settings open and on return to the front', async () => {
  await settingsPage();
  const at = reads();
  expect(at).toBeGreaterThanOrEqual(1);
  kept.countdown_seconds = 8;
  await setVisibility('hidden');
  expect(reads()).toBe(at);
  await setVisibility('visible');
  await pass(10);
  expect(reads()).toBe(at + 1);
  expect(select('Countdown').value).toBe('8');
});

test('a change the server does not answer is sent again while the app stays open', async () => {
  await settingsPage();
  status = 503;
  await press(box(/Auto-play next/));
  expect(box(/Auto-play next/).checked).toBe(false);
  status = 200;
  bodies.length = 0;
  await pass(30_000);
  expect(bodies).toEqual(['{"auto_play_next":false}']);
});

test("a refused change goes back and says Couldn't save the setting.", async () => {
  await settingsPage();
  status = 400;
  await press(box(/Auto-play next/));
  expect(box(/Auto-play next/).checked).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain("Couldn't save the setting.");
});

test('without the flag the settings are this device\'s: no request with them, nothing new', async () => {
  await settingsPage({ offered: false, device: JSON.stringify({ binge: { countdownSec: 9 }, audio: { preferredLang: 'eng' } }) });
  expect(select('Countdown').value).toBe('9');
  expect(select('Audio').value).toBe('en');
  await press(box(/Auto-play next/));
  await setVisibility('visible');
  await pass(30_000);
  expect(asked.filter((a) => a.includes('/me/settings'))).toEqual([]);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(JSON.parse(store.get('chino:settings:v1')!).binge).toMatchObject({ autoPlayNext: false, countdownSec: 9 });
});

test('a change on this device leaves what another tab changed', async () => {
  await settingsPage({ offered: false });
  // Another tab saved meanwhile, and its event has not arrived.
  store.set('chino:settings:v1', JSON.stringify({ binge: { countdownSec: 11 } }));
  await press(box(/Auto-play next/));
  expect(JSON.parse(store.get('chino:settings:v1')!).binge).toMatchObject({ autoPlayNext: false, countdownSec: 11 });
});

test('16.C9: there is no reset to defaults', async () => {
  await settingsPage();
  expect(screen.queryByRole('button', { name: /reset/i })).toBeNull();
});

/** Another tab of this browser saved `value` under `key`, or removed it. */
async function otherTab(key: string, value: string | null) {
  if (value === null) store.delete(key);
  else store.set(key, value);
  await act(async () => void window.dispatchEvent(new StorageEvent('storage', { key, newValue: value })));
}
const COPY = 'chino:playbackSettings:anna';

test('what another tab saved shows at once', async () => {
  await settingsPage();
  const copy = JSON.parse(store.get(COPY)!);
  await otherTab(COPY, JSON.stringify({ ...copy, known: { ...copy.known, countdown_seconds: 12 } }));
  expect(select('Countdown').value).toBe('12');
});

test('signed out in another tab: a press is kept on the device, never swallowed', async () => {
  await settingsPage();
  await otherTab(COPY, null);
  bodies.length = 0;
  await press(box(/Auto-play next/));
  await act(async () => void fireEvent.change(select('Countdown'), { target: { value: '13' } }));
  expect(box(/Auto-play next/).checked).toBe(false);
  expect(select('Countdown').value).toBe('13');
  expect(bodies).toEqual([]);
  expect(JSON.parse(store.get('chino:settings:v1')!).binge).toMatchObject({ autoPlayNext: false, countdownSec: 13 });
});

test('a change waiting is sent as the connection returns', async () => {
  await settingsPage();
  status = 503;
  await press(box(/Auto-play next/));
  status = 200;
  bodies.length = 0;
  await act(async () => void window.dispatchEvent(new Event('online')));
  await pass(10);
  expect(bodies).toEqual(['{"auto_play_next":false}']);
});

test('a server updated while the app runs is noticed on return to the front', async () => {
  kept.countdown_seconds = 8;
  await settingsPage({ offered: false });
  expect(select('Countdown').value).toBe('3');
  flag = true;
  await setVisibility('hidden');
  await setVisibility('visible');
  await pass(10);
  expect(select('Countdown').value).toBe('8');
});

test("a server rolled back while the app runs: no error, the device's settings, and the change sent once it keeps them again", async () => {
  await settingsPage();
  status = 400;
  problem = () => ({ error: 'setting_unknown' });
  flag = false;
  await press(box(/Auto-play next/));
  expect(screen.queryByRole('alert')).toBeNull();
  await press(box(/Auto-skip intros/));
  expect(box(/Auto-skip intros/).checked).toBe(false);
  status = 200;
  flag = true;
  bodies.length = 0;
  await pass(30_000);
  expect(bodies).toEqual(['{"auto_play_next":false}']);
});
