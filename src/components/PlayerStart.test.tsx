// The player that carries out a `start`, or is asked to hand its title over,
// against a stand-in server and hls.js (spec/portal/people.md, A person's own
// devices, Moving).

import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { screenPlayer } from '../lib/devicePlayers';
import { putOrder, StartOrder, type StartWish } from '../lib/deviceStart';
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

/** What the video says of itself, as the test sets it. */
const element = { paused: true, at: 0, ready: 0 };
/** What was asked of the server, in order. */
let asked: string[] = [];
/** The saved place's answer: held until the test lets it go. */
let place: { status: number; body: unknown; held: Promise<void> | null };

beforeEach(() => {
  vi.useFakeTimers();
  forgetServerSubtitleLanguages(null);
  Object.assign(element, { paused: true, at: 0, ready: 0 });
  asked = [];
  place = { status: 200, body: { position_sec: 300 }, held: null };
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  const media = window.HTMLMediaElement.prototype;
  vi.spyOn(media, 'load').mockImplementation(() => {});
  vi.spyOn(media, 'pause').mockImplementation(() => void (element.paused = true));
  vi.spyOn(media, 'play').mockImplementation(async () => void (element.paused = false));
  vi.spyOn(media, 'paused', 'get').mockImplementation(() => element.paused);
  vi.spyOn(media, 'readyState', 'get').mockImplementation(() => element.ready);
  vi.spyOn(media, 'duration', 'get').mockReturnValue(600);
  vi.spyOn(media, 'currentTime', 'get').mockImplementation(() => element.at);
  vi.spyOn(media, 'currentTime', 'set').mockImplementation((v) => void (element.at = v));
  vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.defineProperty(media, 'textTracks', {
    configurable: true,
    get: () => Object.assign(new EventTarget(), { length: 0 }),
  });
  vi.stubGlobal('MediaSource', { isTypeSupported: () => true });
  Object.defineProperty(window.HTMLTrackElement.prototype, 'track', {
    configurable: true,
    get: () => Object.assign(new EventTarget(), { mode: 'disabled', cues: null, activeCues: null }),
  });
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  const Observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const path = String(input).split('?')[0];
    const method = init?.method ?? 'GET';
    asked.push(`${method} ${path}`);
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body ?? {}), { status });
    if (path === '/api/v1/items/title-1/progress' && method === 'GET') {
      await place.held;
      return answer(place.body, place.status);
    }
    if (path === '/api/v1/play/sessions') return answer({ id: 's_new', stream: 'pass', beatSeconds: 30, from: 's_old' }, 201);
    if (path.endsWith('/take')) return answer({ positionSec: 300, state: 'playing' });
    if (path === '/api/v1/me/stream-token') return answer({ stream_token: 't', expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    if (path === '/api/v1/items/title-1') return answer({ id: 'title-1', type: 'movie', title: 'A title', duration_ms: 600_000 });
    if (path.endsWith('/play/info')) return answer({ mode: 'packaged', duration_sec: 600, audio_tracks: [{ index: 0, codec: 'aac', language: 'eng', default: true }], subtitle_tracks: [] });
    if (path.endsWith('/subtitles')) return answer({ subtitles: [{ id: 'de', lang: 'ger', forced: false, format: 'webvtt', url: '/subs/de.vtt' }] });
    return answer({}, 404);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function start(wish: Partial<StartWish> = {}) {
  const order = new StartOrder({ itemId: 'title-1', extraId: null, positionSec: 60, audio: null, paused: false, session: null, from: 'x', ...wish }, Date.now() + 20_000);
  putOrder(order);
  return order;
}

async function open() {
  const view = render(<PlayerPage itemId="title-1" />);
  for (let i = 0; i < 8; i++) await pass();
  const video = () => view.container.querySelector('video')!;
  /** The source comes up. */
  const load = async () => {
    element.ready = 4;
    fireEvent.loadedMetadata(video());
    fireEvent.loadedData(video());
    await pass(500);
  };
  return { view, video, load };
}

/** Time passes in small steps: what a render changes is seen at the next. */
const steps = async () => {
  for (let i = 0; i < 10; i++) await pass(200);
};

const handover = async () => (await screenPlayer()!.obey({ id: '1', from: null, until: 0, do: 'handover', itemId: 'title-1' }, () => true))!.answer;

test('14.C24: asked to hand over before the saved place is read: not_now, never 0', async () => {
  place.held = new Promise(() => {});
  await open();
  expect(await handover()).toEqual({ done: false, reason: 'not_now' });
});

test('14.C24: a saved place that could not be read is no place', async () => {
  place.status = 500;
  await open();
  expect(await handover()).toEqual({ done: false, reason: 'not_now' });
});

test('14.C24: handed over before the player has loaded: the place that waits for it', async () => {
  await open();
  expect(element.ready).toBe(0);
  expect(await handover()).toEqual({ done: true, state: 'playing', positionSec: 300 });
});

test('14.C24: a title without a saved place is handed over at its beginning', async () => {
  place.status = 404;
  await open();
  expect(await handover()).toEqual({ done: true, state: 'playing', positionSec: 0 });
});

test('14.C24: a media key starts nothing while a title is held for a start', async () => {
  start({ positionSec: 60 });
  const p = await open();
  element.paused = false;
  fireEvent.play(p.video());
  expect(element.paused).toBe(true);
});

test('14.C24: no take before the saved place is read', async () => {
  let read = () => {};
  place.held = new Promise((done) => (read = done));
  start({ positionSec: null, session: 's_old' });
  const p = await open();
  await p.load();
  await steps();
  expect(asked.filter((a) => a.endsWith('/take'))).toEqual([]);
  read();
  await steps();
  expect(asked.filter((a) => a.endsWith('/take'))).toHaveLength(1);
});

test('14.C24: a start that says no subtitle shows none, though this browser would take one', async () => {
  localStorage.setItem('chino:settings:v1', JSON.stringify({ subtitles: { preferredLang: 'deu' } }));
  const shown = async (wish: Partial<StartWish>) => {
    const order = start(wish);
    const p = await open();
    await p.load();
    await steps();
    expect(order.over).toMatchObject({ done: true });
    const id = p.view.container.querySelector('video track')?.id ?? null;
    cleanup();
    Object.assign(element, { paused: true, at: 0, ready: 0 });
    return id;
  };
  // Left out, this browser's own choice.
  expect(await shown({})).toBe('de');
  expect(await shown({ subtitle: null })).toBeNull();
});

test('14.C24: while a title moves here nothing plays it: not space, not another remote, not a handover', async () => {
  start({ session: 's_old', local: true });
  const p = await open();
  fireEvent.keyDown(window, { key: ' ', code: 'Space' });
  await pass();
  expect(window.HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  for (const act of ['play', 'pause', 'handover'] as const) {
    const obeyed = await screenPlayer()!.obey({ id: act, from: null, until: 0, do: act, itemId: 'title-1' }, () => true);
    expect(obeyed!.answer).toEqual({ done: false, reason: 'not_now' });
  }
  expect(screenPlayer()!.shows!()!.covered).toBe(true);
  expect(p.video()).toBeTruthy();
});
