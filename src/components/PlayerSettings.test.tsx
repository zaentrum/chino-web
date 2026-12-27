// What a title starts with, by the account's settings (docs/chino, settings
// 16.4.9; 16.C34), against a stand-in server and hls.js.

import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pass } from '../test/server';

const hls = vi.hoisted(() => {
  /** hls.js with no media: what the player asks of its audio. */
  class FakeHls {
    static picked: string[] = [];
    static isSupported = () => true;
    static Events = new Proxy({} as Record<string, string>, { get: (_, key) => String(key) });
    static ErrorTypes = FakeHls.Events;
    static DefaultConfig = { errorController: class {} };
    levels: unknown[] = [];
    allAudioTracks = [
      { name: 'German', lang: 'de', groupId: 'a' },
      { name: 'English', lang: 'en', groupId: 'a' },
      { name: 'Japanese', lang: 'ja', groupId: 'a' },
    ];
    setAudioOption(o: { lang?: string }) {
      FakeHls.picked.push(o.lang ?? '');
    }
    on() {}
    off() {}
    attachMedia() {}
    loadSource() {}
    startLoad() {}
    stopLoad() {}
    recoverMediaError() {}
    destroy() {}
  }
  return { FakeHls };
});

vi.mock('react-oidc-context', () => import('../test/auth'));
vi.mock('hls.js', () => ({ default: hls.FakeHls }));

function storage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

let settingsAnswer: () => Promise<void>;
let audio: string;
let subtitles: string | null;
let asked: string[];
/** The list of subtitle languages: its answer, when let go. */
let languages: () => Promise<number>;
/** /play/info as asked, by its place from 0: the status it is answered with. */
let playInfo: (n: number) => number;
let infoAsks: string[];

/** The player of one title, its server keeping `audio` for the account. */
async function player() {
  const { loadRuntimeConfig } = await import('../lib/runtimeConfig');
  const { PlaybackSettingsSync } = await import('../hooks/usePlaybackSettings');
  const { PlayerPage } = await import('./PlayerPage');
  await loadRuntimeConfig();
  // The app starts, and then the title is opened.
  const app = (title: boolean) => (
    <>
      <PlaybackSettingsSync />
      {title ? <PlayerPage itemId="title-1" /> : null}
    </>
  );
  const { rerender } = render(app(false));
  for (let i = 0; i < 4; i++) await pass(10);
  rerender(app(true));
  for (let i = 0; i < 8; i++) await pass(10);
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  hls.FakeHls.picked = [];
  asked = [];
  audio = 'original';
  subtitles = null;
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-CH']);
  settingsAnswer = async () => {};
  languages = async () => 200;
  playInfo = () => 200;
  infoAsks = [];
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  // The browser decodes: /play/info is asked for with what it does.
  vi.stubGlobal('MediaSource', { isTypeSupported: () => true });
  for (const m of ['load', 'pause'] as const) vi.spyOn(window.HTMLMediaElement.prototype, m).mockImplementation(() => {});
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(async () => {});
  vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.defineProperty(window.HTMLMediaElement.prototype, 'textTracks', {
    configurable: true,
    get: () => Object.assign(new EventTarget(), { length: 0 }),
  });
  // jsdom has no text track behind a <track>.
  const track = Object.assign(new EventTarget(), { mode: 'disabled', cues: null, activeCues: null });
  Object.defineProperty(window.HTMLTrackElement.prototype, 'track', { configurable: true, get: () => track });
  vi.stubGlobal('matchMedia',() => Object.assign(new EventTarget(), { matches: false }));
  const Observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('fetch', async (input: string) => {
    const path = String(input).split('?')[0];
    asked.push(path);
    let body: unknown = null;
    if (path === '/api/config') body = { oidcEnabled: true, oidcIssuer: 'https://sign-in.example', features: { playback_settings: true } };
    else if (path === '/api/v1/me/stream-token') body = { stream_token: 't', expires_at: new Date(Date.now() + 6 * 3600_000).toISOString() };
    else if (path === '/api/v1/items/title-1') body = { id: 'title-1', type: 'movie', title: 'A title', duration_ms: 600_000 };
    else if (path === '/api/v1/items/title-1/play/info') {
      const status = playInfo(infoAsks.push(String(input)) - 1);
      if (status !== 200) return new Response('{}', { status, headers: { 'content-type': 'application/json' } });
      body = {
        mode: 'packaged',
        duration_ms: 600_000,
        audio_tracks: [
          { index: 0, codec: 'aac', language: 'ger', default: true },
          { index: 1, codec: 'aac', language: 'eng' },
          { index: 2, codec: 'aac', language: 'jpn', original: true },
        ],
        subtitle_tracks: [
          { index: 0, codec: 'subrip', language: 'ger' },
          { index: 1, codec: 'subrip', language: 'eng' },
        ],
      };
    } else if (path === '/api/v1/subtitles/languages') {
      const status = await languages();
      if (status !== 200) return new Response('{}', { status, headers: { 'content-type': 'application/json' } });
      body = { languages: ['en', 'de'] };
    }
    else if (path === '/api/v1/items/title-1/subtitles') body = { subtitles: [] };
    else if (path === '/api/v1/me/settings') {
      await settingsAnswer();
      body = { audio_language: audio, subtitle_language: subtitles, auto_skip_intro: null, auto_play_next: null, countdown_seconds: null };
    }
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404, headers: { 'content-type': 'application/json' } });
  });
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("original, the first value, plays the title's original language, not the file's default", async () => {
  await player();
  expect(hls.FakeHls.picked.at(-1)).toBe('ja');
});

test("the account's audio language is the one a title starts in", async () => {
  audio = 'en';
  await player();
  expect(hls.FakeHls.picked.at(-1)).toBe('en');
});

test('a title starts without waiting for the settings, and keeps its audio when they come', async () => {
  audio = 'en';
  let answer = () => {};
  settingsAnswer = () => new Promise<void>((resolve) => (answer = resolve));
  await player();
  // Started on the first value while the read is out.
  expect(asked).toContain('/api/v1/me/settings');
  expect(hls.FakeHls.picked.at(-1)).toBe('ja');
  answer();
  for (let i = 0; i < 6; i++) await pass(10);
  expect(hls.FakeHls.picked.at(-1)).toBe('ja');
  expect(hls.FakeHls.picked).not.toContain('en');
});

/** The subtitle on, by its <track>'s language. */
const subtitleOn = () => document.querySelector('track')?.getAttribute('srclang');

test("a playing title keeps its subtitles when the settings' answer comes", async () => {
  subtitles = 'en';
  let answer = () => {};
  settingsAnswer = () => new Promise<void>((resolve) => (answer = resolve));
  await player();
  // The first value: the browser's language, which the server offers.
  expect(subtitleOn()).toBe('de');
  answer();
  for (let i = 0; i < 6; i++) await pass(10);
  expect(subtitleOn()).toBe('de');
});

test('no list of subtitle languages: off, not the browser\'s language on a guess', async () => {
  languages = async () => 503;
  await player();
  expect(subtitleOn()).toBeUndefined();
});

test('a list that comes after the title started applies from the next title', async () => {
  let answer = () => {};
  languages = () => new Promise<number>((resolve) => (answer = () => resolve(200)));
  await player();
  expect(subtitleOn()).toBeUndefined();
  answer();
  for (let i = 0; i < 6; i++) await pass(10);
  expect(subtitleOn()).toBeUndefined();
});

/** The browser says late that it cannot decode HEVC after all: the title is
 *  asked for again, with other caps. */
function refusesHevcLate() {
  let refuse = () => {};
  Object.defineProperty(navigator, 'mediaCapabilities', {
    configurable: true,
    value: { decodingInfo: () => new Promise((resolve) => (refuse = () => resolve({ supported: false }))) },
  });
  return async () => {
    refuse();
    for (let i = 0; i < 8; i++) await pass(10);
  };
}

test('asked again for other caps, a title keeps the audio setting it started with', async () => {
  const again = refusesHevcLate();
  let answer = () => {};
  audio = 'en';
  settingsAnswer = () => new Promise<void>((resolve) => (answer = resolve));
  await player();
  answer();
  for (let i = 0; i < 6; i++) await pass(10);
  await again();
  expect(infoAsks.length).toBe(2);
  expect(hls.FakeHls.picked.at(-1)).toBe('ja');
  expect(hls.FakeHls.picked).not.toContain('en');
});

test('a title asked for again that fails keeps its audio', async () => {
  const again = refusesHevcLate();
  audio = 'en';
  playInfo = (n) => (n === 0 ? 200 : 503);
  await player();
  await again();
  expect(infoAsks.length).toBe(2);
  expect(hls.FakeHls.picked.at(-1)).toBe('en');
});
