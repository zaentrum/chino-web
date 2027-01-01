// The audio and subtitles kept with a title's resume point (spec/chino/
// playback.md 11.C56), in the player against a stand-in server and hls.js.

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { putOrder, StartOrder } from '../lib/deviceStart';
import { zapExpandAddress } from '../lib/playerBack';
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

/** What the video says of itself. */
const element = { paused: true, at: 0 };
/** Each <track>'s text track, and the video's list of them. */
let textTracks = new WeakMap<Element, { mode: string }>();
let list: EventTarget;
/** The bodies of the progress saves. */
let saved: Record<string, unknown>[] = [];
/** The progress answer, and what it waits for. */
let place: { body: unknown; held: Promise<void> | null; status?: number };
/** The title's sidecars. */
let sidecars: unknown[] = [];

const AUDIO = [
  { index: 0, codec: 'aac', language: 'eng', default: true, rendition: 'a-en' },
  { index: 1, codec: 'aac', language: 'ger', title: 'Commentary', commentary: true },
  { index: 2, codec: 'aac', language: 'ger' },
];
const sidecar = (id: string, lang: string, label?: string) => ({ id, lang, label, format: 'webvtt', url: `/subs/${id}.vtt` });
const de = { language: 'de', commentary: false, described: false };
const sdh = { language: 'en', sdh: true, forced: false, commentary: false };

beforeEach(() => {
  vi.useFakeTimers();
  forgetServerSubtitleLanguages(null);
  Object.assign(element, { paused: true, at: 0 });
  saved = [];
  place = { body: { position_sec: 300 }, held: null };
  sidecars = [sidecar('de', 'ger'), sidecar('en', 'eng'), sidecar('en-sdh', 'eng', 'English SDH')];
  textTracks = new WeakMap();
  list = Object.assign(new EventTarget(), { length: 0 });
  window.history.replaceState(null, '', '/player/title-1');
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  // The settings: English audio, German subtitles.
  localStorage.setItem('chino:settings:v1', JSON.stringify({ audio: { preferredLang: 'en' }, subtitles: { preferredLang: 'de' } }));
  const media = window.HTMLMediaElement.prototype;
  vi.spyOn(media, 'load').mockImplementation(() => {});
  vi.spyOn(media, 'pause').mockImplementation(() => void (element.paused = true));
  vi.spyOn(media, 'play').mockImplementation(async () => void (element.paused = false));
  vi.spyOn(media, 'paused', 'get').mockImplementation(() => element.paused);
  vi.spyOn(media, 'readyState', 'get').mockReturnValue(4);
  vi.spyOn(media, 'duration', 'get').mockReturnValue(600);
  vi.spyOn(media, 'currentTime', 'get').mockImplementation(() => element.at);
  vi.spyOn(media, 'currentTime', 'set').mockImplementation((v) => void (element.at = v));
  vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.defineProperty(media, 'textTracks', { configurable: true, get: () => list });
  Object.defineProperty(window.HTMLTrackElement.prototype, 'track', {
    configurable: true,
    get(this: Element) {
      let t = textTracks.get(this);
      if (!t) textTracks.set(this, (t = Object.assign(new EventTarget(), { mode: 'disabled', cues: null, activeCues: null })));
      return t;
    },
  });
  vi.stubGlobal('MediaSource', { isTypeSupported: () => true });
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
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body ?? {}), { status });
    if (path === '/api/v1/items/title-1/progress') {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        saved.push(body);
        return answer({});
      }
      // As the browser's fetch: an aborted one is rejected, not answered.
      const signal = init?.signal;
      await new Promise<void>((done, failed) => {
        const abort = () => failed(new DOMException('aborted', 'AbortError'));
        if (signal?.aborted) return abort();
        signal?.addEventListener('abort', abort);
        void Promise.resolve(place.held).then(() => done());
      });
      return answer(place.body, place.status);
    }
    if (path === '/api/v1/me/stream-token') return answer({ stream_token: 't', expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    if (path === '/api/v1/items/title-1') return answer({ id: 'title-1', type: 'movie', title: 'A title', duration_ms: 600_000 });
    if (path.endsWith('/play/info')) return answer({ mode: 'packaged', duration_ms: 600_000, audio_tracks: AUDIO, subtitle_tracks: [] });
    if (path.endsWith('/subtitles')) return answer({ subtitles: sidecars });
    return answer({}, 404);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const steps = async () => {
  for (let i = 0; i < 10; i++) await pass(100);
};

async function open(address = '') {
  window.history.replaceState(null, '', `/player/title-1${address}`);
  const view = render(<PlayerPage itemId="title-1" />);
  await steps();
  const video = () => view.container.querySelector('video')!;
  /** The source comes up, the title at its place. */
  const load = async () => {
    fireEvent.loadedMetadata(video());
    fireEvent.loadedData(video());
    await steps();
  };
  const click = async (el: Element) => {
    await act(async () => void fireEvent.click(el));
    await steps();
  };
  const rows = (menu: string) => [...view.container.querySelectorAll(`[role="menu"][aria-label="${menu}"] [role="menuitemradio"]`)];
  return {
    view,
    video,
    load,
    /** The sidecar the video is given; null for none. */
    track: () => view.container.querySelector('video track')?.id ?? null,
    /** The audio that plays, as its button names it. */
    audio: () => view.getByRole('button', { name: /^Audio/ }).getAttribute('aria-label'),
    pickAudio: async (name: RegExp) => {
      await click(view.getByRole('button', { name: /^Audio/ }));
      await click(rows('audio').find((r) => name.test(r.textContent ?? ''))!);
    },
    pickSubtitle: async (name: string) => {
      await click(view.getByTitle('Subtitles'));
      await click(rows('subtitles').find((r) => r.textContent?.trim() === name)!);
    },
    /** Plays from where it is told to and saves as the interval does; the
     *  tracks of the last save. */
    save: async () => {
      fireEvent.loadedData(video());
      element.paused = false;
      element.at = 310;
      await pass(10_000);
      return saved.at(-1)!.tracks;
    },
  };
}

const KEPT = { position_sec: 300, tracks: { audio: de, subtitle: { language: 'off' } } };

test('11.C56: resume plays the kept audio with subtitles off, over the settings, and saves them again', async () => {
  place.body = KEPT;
  const p = await open();
  expect(p.audio()).toBe('Audio: German');
  expect(p.track()).toBeNull();
  expect(await p.save()).toEqual(KEPT.tracks);
});

test('11.C56: an answer that comes after the play info is still applied', async () => {
  let read = () => {};
  place = { body: { position_sec: 300, tracks: { audio: de, subtitle: sdh } }, held: new Promise((done) => (read = done)) };
  const p = await open();
  expect(p.audio()).toBe('Audio: English');
  read();
  await steps();
  expect(p.audio()).toBe('Audio: German');
  expect(p.track()).toBe('en-sdh');
});

test('11.C56: a place said in the address (?resume) takes the kept pick too', async () => {
  place.body = KEPT;
  const p = await open('?resume=200');
  expect(p.audio()).toBe('Audio: German');
  expect(p.track()).toBeNull();
});

test("11.C56: Zap's expand is no resume: the preview's place, no kept pick, none sent unless picked", async () => {
  // Also from so early a second that the player goes by the saved place.
  for (const sec of [200, 0]) {
    place.body = KEPT;
    saved = [];
    const p = await open(new URL(zapExpandAddress('title-1', sec), 'http://app').search);
    await p.load();
    expect(p.audio()).toBe('Audio: English');
    expect(p.track()).toBe('de');
    expect(window.location.search).toBe('');
    expect(await p.save()).toBeUndefined();
    await p.pickSubtitle('off');
    expect(await p.save()).toEqual({ subtitle: { language: 'off' } });
    cleanup();
    Object.assign(element, { paused: true, at: 0 });
  }
});

test('11.C56: start over plays the kept pick', async () => {
  place.body = KEPT;
  const p = await open('?startover=1');
  expect(p.audio()).toBe('Audio: German');
  expect(await p.save()).toEqual(KEPT.tracks);
});

/** A start from another device, naming what it names. */
async function started(wish: { audio: string | null; subtitle?: string | null }) {
  const order = new StartOrder(
    { itemId: 'title-1', extraId: null, positionSec: 300, paused: true, session: null, from: 'x', ...wish },
    Date.now() + 20_000,
  );
  putOrder(order);
  const p = await open();
  await p.load();
  await steps();
  return { p, order };
}

test('11.C56: the tracks a start from another device names win over the kept ones, and are no pick', async () => {
  place.body = { position_sec: 300, tracks: { audio: de, subtitle: sdh } };
  const { p, order } = await started({ audio: 'a-en', subtitle: null });
  expect(p.audio()).toBe('Audio: English');
  expect(p.track()).toBeNull();
  expect(await p.save()).toBeUndefined();
  order.fail('not_now');
});

test('11.C56: a start from another device that names no track takes the kept pick', async () => {
  place.body = KEPT;
  const { p, order } = await started({ audio: null });
  expect(p.audio()).toBe('Audio: German');
  expect(p.track()).toBeNull();
  expect(await p.save()).toEqual(KEPT.tracks);
  order.fail('not_now');
});

test('11.C56: the next episode of a run starts from the settings, and sends no pick', async () => {
  place.body = KEPT;
  const p = await open('?binge=1');
  expect(p.audio()).toBe('Audio: English');
  expect(p.track()).toBe('de');
  expect(await p.save()).toBeUndefined();
});

test('11.C56: what the settings or the file chose is never sent', async () => {
  const p = await open();
  expect(await p.save()).toBeUndefined();
});

const ELSEWHERE = { audio: { ...de, described: true }, subtitle: { ...sdh, language: 'fr' } };

for (const address of ['', '?startover=1']) {
  test(`11.C56: a kept pick the title has no track for leaves the settings, and is sent back as it is (${address || 'resume'})`, async () => {
    place.body = { position_sec: 300, tracks: ELSEWHERE };
    const p = await open(address);
    expect(p.audio()).toBe('Audio: English');
    expect(p.track()).toBe('de');
    expect(await p.save()).toEqual(ELSEWHERE);
    // The viewer's own pick takes its member's place, and that one only.
    await p.pickSubtitle('off');
    expect(await p.save()).toEqual({ ...ELSEWHERE, subtitle: { language: 'off' } });
  });
}

test('11.C56: after a read that failed, a pick made past the first 30 seconds is saved at once and wins after a reload', async () => {
  place = { body: {}, status: 503, held: null };
  const p = await open();
  await p.load();
  element.paused = true;
  element.at = 320;
  await p.pickSubtitle('English');
  expect(saved.at(-1)).toMatchObject({ position_sec: 320, tracks: { subtitle: { ...sdh, sdh: false } } });
  cleanup();
  // The player loaded again reads what that save left at the server.
  place = { body: { position_sec: 320, tracks: { audio: de, ...(saved.at(-1)!.tracks as object) } }, held: null };
  const again = await open();
  expect(again.track()).toBe('en');
});

test('11.C56: after a read that failed, a pick in the first 30 seconds saves nothing by itself', async () => {
  place = { body: {}, status: 503, held: null };
  const p = await open();
  await p.load();
  element.paused = true;
  element.at = 12;
  await p.pickSubtitle('English');
  expect(saved).toEqual([]);
  expect(await p.save()).toEqual({ subtitle: { ...sdh, sdh: false } });
});

test('11.C56: a pick is saved at once, paused too, and only the member picked', async () => {
  const p = await open();
  await p.load();
  element.paused = true;
  element.at = 320;
  await p.pickSubtitle('off');
  expect(element.paused).toBe(true);
  expect(saved.at(-1)).toMatchObject({ position_sec: 320, tracks: { subtitle: { language: 'off' } } });
  expect(saved.at(-1)!.tracks).not.toHaveProperty('audio');
  await p.pickAudio(/^German(?! ·)/);
  expect(saved.at(-1)!.tracks).toEqual({ audio: de, subtitle: { language: 'off' } });
});

test('11.C56: a pick made before the answer stands', async () => {
  let read = () => {};
  place = { body: KEPT, held: new Promise((done) => (read = done)) };
  const p = await open('?resume=200');
  await p.pickSubtitle('English');
  read();
  await steps();
  expect(p.track()).toBe('en');
  expect(p.audio()).toBe('Audio: German');
});

for (const address of ['', '?startover=1']) {
  test(`11.C56: the play info answering first loses neither the kept pick nor the place (${address || 'resume'})`, async () => {
    let read = () => {};
    place = { body: KEPT, held: new Promise((done) => (read = done)) };
    const p = await open(address);
    read();
    await steps();
    await p.load();
    expect(p.audio()).toBe('Audio: German');
    expect(element.at).toBe(address ? 0 : 300);
    expect(window.location.search).toBe('');
  });
}

/** The browser shows the video itself, and its tracks have settled. */
async function inPictureInPicture() {
  const p = await open();
  await p.load();
  element.paused = true;
  element.at = 320;
  let shown: Element | null = p.video();
  Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, get: () => shown });
  await act(async () => void fireEvent(p.video(), new Event('enterpictureinpicture')));
  await pass(5_000);
  const mode = () => (p.view.container.querySelector('video track') as HTMLTrackElement).track as unknown as { mode: string };
  return {
    ...p,
    mode,
    /** The subtitle's track goes off, as the browser says it. */
    off: async () => {
      mode().mode = 'disabled';
      await act(async () => void list.dispatchEvent(new Event('change')));
    },
    leave: async () => {
      shown = null;
      await act(async () => void fireEvent(p.video(), new Event('leavepictureinpicture')));
    },
  };
}

const offSaved = () => saved.some((b) => (b.tracks as { subtitle?: { language: string } } | undefined)?.subtitle?.language === 'off');

test("11.C56: Off in the browser's own controls is a pick", async () => {
  const p = await inPictureInPicture();
  await p.off();
  await pass(3_000);
  expect(saved.at(-1)!.tracks).toEqual({ subtitle: { language: 'off' } });
  expect(p.track()).toBeNull();
});

test('11.C56: a track the browser turns off as the source is built again is no pick', async () => {
  const p = await inPictureInPicture();
  await act(async () => void fireEvent(p.video(), new Event('emptied')));
  await p.off();
  await pass(3_000);
  expect(offSaved()).toBe(false);
  expect(p.track()).toBe('de');
  expect(p.mode().mode).toBe('showing');
});

test('11.C56: a track the browser turns off at an audio switch is no pick', async () => {
  const p = await inPictureInPicture();
  // Picked, so that it stays on whatever the audio.
  await p.pickSubtitle('German');
  await pass(5_000);
  await p.pickAudio(/^German(?! ·)/);
  await p.off();
  await pass(3_000);
  expect(offSaved()).toBe(false);
  expect(p.track()).toBe('de');
});

test('11.C56: a track the browser turns off on leaving picture-in-picture is no pick, whichever it says first', async () => {
  for (const first of ['track', 'leave'] as const) {
    const p = await inPictureInPicture();
    if (first === 'track') {
      await p.off();
      await pass(100);
      await p.leave();
    } else {
      await p.leave();
      await p.off();
    }
    await pass(3_000);
    expect(offSaved()).toBe(false);
    expect(p.track()).toBe('de');
    cleanup();
  }
});

test("11.C56: the foreign-language parts turned off in the browser's controls are no pick of off", async () => {
  sidecars = [{ ...sidecar('en-parts', 'eng'), forced: true }];
  const p = await inPictureInPicture();
  expect(p.track()).toBe('en-parts');
  await p.off();
  await pass(3_000);
  expect(offSaved()).toBe(false);
});
