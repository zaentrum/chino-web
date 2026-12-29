// The player's subtitles with the foreign-language parts (change 12.C4),
// against a stand-in server and hls.js: what the button and the menu show,
// and which track the <video> is given.

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { forgetServerSubtitleLanguages } from '../lib/subtitles';
import { pass } from '../test/server';
import { PlayerPage } from './PlayerPage';

const hls = vi.hoisted(() => {
  /** hls.js with no media. */
  class FakeHls {
    static isSupported = () => true;
    static Events = new Proxy({} as Record<string, string>, { get: (_, key) => String(key) });
    static ErrorTypes = FakeHls.Events;
    static DefaultConfig = { errorController: class {} };
    levels: unknown[] = [];
    allAudioTracks: unknown[] = [];
    audioTracks: unknown[] = [];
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

const audio = (...languages: string[]) => languages.map((language, index) => ({ index, codec: 'aac', language, default: index === 0 }));
const sidecar = (id: string, lang: string, forced = false) => ({ id, lang, forced, format: 'webvtt', url: `/subs/${id}.vtt` });

beforeEach(() => {
  vi.useFakeTimers();
  forgetServerSubtitleLanguages(null);
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  for (const m of ['load', 'pause'] as const) vi.spyOn(window.HTMLMediaElement.prototype, m).mockImplementation(() => {});
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(async () => {});
  vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.defineProperty(window.HTMLMediaElement.prototype, 'textTracks', {
    configurable: true,
    get: () => Object.assign(new EventTarget(), { length: 0 }),
  });
  // The browser decodes: /play/info and the sidecars are asked for with what it does.
  vi.stubGlobal('MediaSource', { isTypeSupported: () => true });
  // jsdom gives a <track> no text track: an empty one, with no cues.
  Object.defineProperty(window.HTMLTrackElement.prototype, 'track', {
    configurable: true,
    get: () => Object.assign(new EventTarget(), { mode: 'disabled', cues: null, activeCues: null }),
  });
  vi.stubGlobal('matchMedia', () =>Object.assign(new EventTarget(), { matches: false }));
  const Observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(languages: string[], subtitles: ReturnType<typeof sidecar>[]) {
  vi.stubGlobal('fetch', async (input: string) => {
    const path = String(input).split('?')[0];
    const body =
      path === '/api/v1/me/stream-token'
        ? { stream_token: 'the-stream-token', expires_at: new Date(Date.now() + 6 * 3600_000).toISOString() }
        : path === '/api/v1/items/title-1'
          ? { id: 'title-1', type: 'movie', title: 'A title', duration_ms: 600_000 }
          : path === '/api/v1/items/title-1/play/info'
            ? { mode: 'packaged', duration_sec: 600, video_codec: 'h264', audio_tracks: audio(...languages), subtitle_tracks: [] }
            : path === '/api/v1/items/title-1/subtitles'
              ? { subtitles }
              : null;
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
  });
  const view = render(<PlayerPage itemId="title-1" />);
  for (let i = 0; i < 8; i++) await pass();
  const button = () => view.queryByTitle('Subtitles');
  const click = async (el: Element) => {
    await act(async () => void fireEvent.click(el));
    for (let i = 0; i < 3; i++) await pass();
  };
  return {
    button,
    click,
    /** The id of the track the video is given; null for none. */
    track: () => view.container.querySelector('video track')?.id ?? null,
    /** The menu's rows of one choice, and which is marked. */
    rows: () =>
      [...view.container.querySelectorAll('[role="menu"][aria-label="subtitles"] [role="menuitemradio"]')].map(
        (row) => `${row.textContent?.trim()}${row.getAttribute('aria-checked') === 'true' ? ' *' : ''}`,
      ),
    pick: async (name: string) => {
      const row = [...view.container.querySelectorAll('[role="menuitemradio"]')].find((r) => r.textContent?.trim() === name);
      await click(row!);
    },
    audio: async (name: RegExp) => {
      await click(view.getByRole('button', { name: /^Audio/ }));
      const row = [...view.container.querySelectorAll('[role="menu"][aria-label="audio"] [role="menuitemradio"]')].find((r) => name.test(r.textContent ?? ''));
      await click(row!);
    },
  };
}

const ON = 'bg-chino-accent';
const DUBBED = [sidecar('en', 'eng'), sidecar('en-parts', 'eng', true), sidecar('de-parts', 'ger', true)];

test('12.C4: the parts are on as the title starts, the mark on "off", the accent not lit, no row of theirs', async () => {
  const p = await open(['eng', 'ger'], DUBBED);
  expect(p.track()).toBe('en-parts');
  expect(p.button()!.className).not.toContain(ON);
  await p.click(p.button()!);
  expect(p.rows()).toEqual(['off *', 'English']);
});

test('12.C4: a listed subtitle replaces the parts, and "off" brings them back', async () => {
  const p = await open(['eng', 'ger'], DUBBED);
  await p.click(p.button()!);
  await p.pick('English');
  expect(p.track()).toBe('en');
  expect(p.button()!.className).toContain(ON);
  // The menu stays open after a pick.
  expect(p.rows()).toEqual(['off', 'English *']);
  await p.pick('off');
  expect(p.track()).toBe('en-parts');
  expect(p.button()!.className).not.toContain(ON);
});

test('12.C4: the parts follow the audio, after the viewer\'s "off" too, and none in a language without them', async () => {
  const p = await open(['eng', 'ger', 'fre'], DUBBED);
  await p.click(p.button()!);
  await p.pick('off');
  await p.audio(/German/);
  expect(p.track()).toBe('de-parts');
  await p.audio(/French/);
  expect(p.track()).toBe(null);
});

test('12.C4: only parts and one audio track: no subtitles button, the parts on', async () => {
  const p = await open(['eng'], [sidecar('en-parts', 'eng', true)]);
  expect(p.track()).toBe('en-parts');
  expect(p.button()).toBeNull();
});

test('12.C4: only parts and two audio tracks: a menu that holds "off" alone', async () => {
  const p = await open(['eng', 'ger'], [sidecar('en-parts', 'eng', true)]);
  await p.click(p.button()!);
  expect(p.rows()).toEqual(['off *']);
});
