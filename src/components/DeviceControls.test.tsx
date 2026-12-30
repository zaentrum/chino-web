// The full controls of another of the person's devices
// (spec/chino/casting.md 14.7.4, 14.7.11; 14.C20), against a stand-in server:
// how they open and close, what they show, what each control asks, and what
// happens while they are open.
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { emptyStorage } from '../test/playServer';
import { pass, setVisibility } from '../test/server';
import { devicesServer, HELLO } from '../test/devicesServer';
import { TOKEN, useAuth } from '../test/auth';
import { useHideDeviceBar } from '../hooks/useBarHidden';
import { useDevices } from '../hooks/useDevices';
import { canAsk } from '../lib/devices';
import { browserControlsHistory } from '../lib/controlsStep';
import { DeviceBar } from './DeviceBar';

vi.mock('react-oidc-context', () => import('../test/auth'));
const offered = { config: null as null | { oidcIssuer: string; oidcClientId: { web: string }; features: object } };
vi.mock('../lib/runtimeConfig', async (original) => ({
  ...(await original<typeof import('../lib/runtimeConfig')>()),
  devicesOffered: () => true,
  getRuntimeConfig: () => offered.config,
}));

/** Each test begins well after the one before: what the page keeps of a device,
 *  the time of its last level with it, stays from one to the next. */
let clock = Date.now();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime((clock += 1_000_000));
  offered.config = null;
  vi.stubGlobal('localStorage', emptyStorage());
  vi.stubGlobal('sessionStorage', emptyStorage());
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  window.history.replaceState(null, '');
  await setVisibility('visible');
});

afterEach(async () => {
  cleanup();
  // What is still out gives up, and frees the device for the next test.
  await pass(10_000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await pass();
  }
}

type More = Record<string, unknown>;
const playing = (more: More = {}) => ({
  itemId: 'item-2',
  extraId: null,
  title: 'Pioneer One',
  code: 'S01E02',
  state: 'playing',
  positionSec: 1000,
  ageMs: 0,
  durationSec: 2000,
  rate: 1,
  audio: 'a1',
  subtitle: null,
  volume: 80,
  muted: false,
  part: null,
  startedAt: '2026-11-15T18:00:00Z',
  ...more,
});
const tv = (more: More | null = {}, own: More = {}) => ({
  ref: 'd_tv',
  name: 'Living Room TV',
  kind: 'tv',
  connected: true,
  can: canAsk(true),
  playing: more && playing(more),
  ...own,
});
const TABLET = {
  ...tv({ itemId: 'item-9', title: 'Sprite Fright', code: null, state: 'paused', startedAt: '2026-11-15T17:00:00Z' }),
  ref: 'd_tablet',
  name: "Alex's tablet",
  kind: 'tablet',
};

const AUDIO = [
  { index: 0, codec: 'eac3', language: 'eng', channels: 6, group: 'ec3', rendition: 'a0' },
  { index: 1, codec: 'aac', language: 'eng', channels: 2, group: 'ec3', rendition: 'a1' },
  { index: 2, codec: 'aac', language: 'ger', channels: 2, group: 'ec3', rendition: 'a2' },
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const refused = (reason: string) => () => json({ error: 'device_refused', reason }, 409);

function servers() {
  const devices = devicesServer();
  const asks: { url: string; body: Record<string, unknown>; signal: AbortSignal }[] = [];
  const reads: string[] = [];
  const to = {
    answer: (_: Record<string, unknown>): Response | Promise<Response> | 'never' => json({ state: 'playing', positionSec: 1010 }),
    audio: AUDIO as More[],
    movie: false,
    episodes: 3,
    /** Reads of an address with this in it stay unanswered. */
    hang: null as string | null,
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const u = String(url);
    if (u.endsWith('/ask')) {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      asks.push({ url: u, body, signal: init.signal! });
      const answer = to.answer(body);
      return answer === 'never' ? new Promise<Response>(() => {}) : answer;
    }
    if (u.startsWith('/api/v1/me/devices')) return devices.fetch(u, init);
    if (u.endsWith('/stream-token')) {
      return json({ stream_token: 'st', expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    }
    reads.push(u);
    if (to.hang && u.includes(to.hang)) return new Promise<Response>(() => {});
    const item = /^\/api\/v1\/items\/(item-\d+)(.*)$/.exec(u);
    if (item) {
      const [, id, rest] = item;
      if (rest === '') {
        return json(to.movie ? { type: 'movie', title: 'Sintel' } : { type: 'episode', title: `Episode of ${id}`, parent_id: 'series-1' });
      }
      if (rest === '/segments') {
        return json({ segments: [{ kind: 'intro', start_ms: 60_000, end_ms: 90_000 }, { kind: 'chapter', start_ms: 0, end_ms: 0 }] });
      }
      if (rest.startsWith('/play/info?')) {
        return json({ mode: 'packaged', audio_tracks: to.audio, subtitle_tracks: [{ index: 4, codec: 'subrip', language: 'eng' }] });
      }
      if (rest === '/subtitles') return json({ subtitles: [{ id: 'side-fr', lang: 'fre', url: '/x' }] });
    }
    if (u === '/api/v1/series/series-1/episodes') {
      return json({
        seasons: [
          { season: 1, episodes: Array.from({ length: to.episodes }, (_, i) => ({ id: `item-${i + 1}`, episode_number: i + 1, title: `Name ${i + 1}` })) },
        ],
      });
    }
    return new Response('{}', { status: 404 });
  });
  return { devices, asks, reads, to };
}

/** The app as far as these need it: the connection, the bar, and the step the
 *  app takes of the controls' history (App). */
function Harness({ zap = false }: { zap?: boolean }) {
  useDevices();
  useEffect(() => {
    const pop = () => void browserControlsHistory().popped();
    window.addEventListener('popstate', pop);
    browserControlsHistory();
    return () => window.removeEventListener('popstate', pop);
  }, []);
  return (
    <>
      <DeviceBar />
      {zap && <Zap />}
    </>
  );
}

/** A page without the bar, as zap is one. */
function Zap() {
  useHideDeviceBar(true);
  return null;
}

const bar = () => screen.queryByRole('region', { name: 'devices' });
const barButton = () => within(bar()!).getByRole('button', { name: /on Living Room TV|to Living Room TV/ });
const controls = () => document.querySelector<HTMLElement>('.chino-controls');
const inControls = () => within(controls()!);
const button = (name: string | RegExp) => inControls().getByRole('button', { name });
const maybe = (name: string | RegExp) => inControls().queryByRole('button', { name });
const slider = (name: string) => inControls().getByRole('slider', { name }) as HTMLInputElement;
const busy = (name: string | RegExp) => button(name).getAttribute('aria-busy') === 'true';
const off = (name: string | RegExp) => (button(name) as HTMLButtonElement).disabled;
const notice = () => screen.queryByRole('alert');
const texts = (selector: string) => [...controls()!.querySelectorAll(selector)].map((e) => e.textContent);

async function connect(list: unknown[] = [tv()], prepare: (s: ReturnType<typeof servers>) => void = () => {}) {
  const s = servers();
  prepare(s);
  const view = render(<Harness />);
  await settle();
  await pass(500);
  const hello = async (devices: unknown[]) => {
    s.devices.last().hello({ ...HELLO, ref: 'd_me', arrived: Date.now(), devices });
    await settle();
  };
  await hello(list);
  const say = async (name: string, data: unknown) => {
    s.devices.last().event(name, data);
    await settle();
  };
  return { ...s, view, say, hello };
}

async function openControls() {
  fireEvent.click(barButton());
  await settle();
}

async function open(list: unknown[] = [tv()], prepare?: (s: ReturnType<typeof servers>) => void) {
  const s = await connect(list, prepare);
  await openControls();
  return s;
}

const press = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await settle();
};
const key = async (k: string, more: Record<string, unknown> = {}, on: Element = document.activeElement!) => {
  fireEvent.keyDown(on, { key: k, ...more });
  await settle();
};
/** A drag of a slider: it moves, and ends. */
const drag = async (name: string, ...values: number[]) => {
  const el = slider(name);
  for (const value of values) fireEvent.input(el, { target: { value: String(value) } });
  await act(async () => {
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};
const asked = (s: { asks: { body: Record<string, unknown> }[] }) => s.asks.map((a) => ({ ...a.body, by: undefined }));
/** A pointer's event with its id, which jsdom's own leave out. */
const finger = (type: string, on: EventTarget, pointerId: number) =>
  fireEvent(on as Element, Object.assign(new MouseEvent(type, { bubbles: true }), { pointerId }));

test('14.C20: a press on the bar opens them; the arrow, Escape and back close them, the focus on the bar again, the address as it was', async () => {
  const s = await connect();
  expect(controls()).toBeNull();
  const address = window.location.href;
  const length = window.history.length;
  for (const close of [
    () => fireEvent.click(button('close')),
    () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' }),
    () => window.history.back(),
  ]) {
    await openControls();
    expect(controls()!.getAttribute('role')).toBe('dialog');
    expect(controls()!.getAttribute('aria-modal')).toBe('true');
    expect(controls()!.getAttribute('aria-label')).toBe('Pioneer One — S01E02');
    expect(document.activeElement).toBe(controls());
    // The page behind is not reached and does not scroll.
    expect(s.view.container.hasAttribute('inert')).toBe(true);
    expect(document.documentElement.style.overflow).toBe('hidden');
    await act(async () => close());
    await pass(100);
    await settle();
    expect(controls()).toBeNull();
    expect(s.view.container.hasAttribute('inert')).toBe(false);
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.activeElement).toBe(barButton());
    expect(window.location.href).toBe(address);
  }
  expect(window.history.length).toBeLessThanOrEqual(length + 1);
  expect(s.asks).toHaveLength(0);
});

test("14.C20: what they show: the title, the code with the episode's title, what the device does and where, the place and both times", async () => {
  await open();
  expect(inControls().getByRole('heading', { name: 'Pioneer One' })).toBeTruthy();
  expect(inControls().getByText('S01E02 · Name 2')).toBeTruthy();
  expect(inControls().getByText('playing on Living Room TV')).toBeTruthy();
  expect(controls()!.querySelector('img')!.getAttribute('src')).toBe('/api/v1/items/item-2/poster?stream=st');
  expect(texts('.cc-time')).toEqual(['16:40', '33:20']);
  await pass(10_000);
  expect(texts('.cc-time')).toEqual(['16:50', '33:20']);
  // The marked parts, as the player's: the intro, never a chapter.
  expect([...controls()!.querySelectorAll('[data-segment]')].map((e) => e.getAttribute('data-segment'))).toEqual(['intro']);
  expect(slider('volume').value).toBe('80');
  for (const name of ['close', 'devices', 'previous episode', 'back 10 seconds', 'pause', 'forward 10 seconds', 'next episode', 'audio and subtitles', 'volume, 80%', 'stop']) {
    expect(button(name)).toBeTruthy();
  }
});

test('14.C20: each control asks its one thing of the device, by this browser', async () => {
  const s = await open();
  for (const name of ['pause', 'back 10 seconds', 'forward 10 seconds', 'previous episode', 'next episode', 'volume, 80%', 'stop']) {
    await press(name);
  }
  await drag('position', 1200);
  await pass(600);
  await drag('volume', 35);
  await s.say('device', tv({ part: 'intro', state: 'paused', muted: true }));
  await press('skip intro');
  await press('play');
  await press('volume, 0%');
  await press('audio and subtitles');
  const panel = () => within(inControls().getByRole('dialog', { name: 'audio and subtitles' }));
  fireEvent.click(panel().getByRole('menuitemradio', { name: /German/ }));
  await settle();
  fireEvent.click(panel().getByRole('menuitemradio', { name: 'English' }));
  await settle();
  fireEvent.click(panel().getByRole('menuitemradio', { name: 'off' }));
  await settle();
  expect(s.asks.every((a) => a.url === '/api/v1/me/devices/d_tv/ask' && a.body.by === 'd_me')).toBe(true);
  expect(asked(s)).toEqual([
    { do: 'pause' },
    { do: 'back' },
    { do: 'forward' },
    { do: 'previous' },
    { do: 'next' },
    { do: 'volume', muted: true },
    { do: 'stop' },
    { do: 'seek', positionSec: 1200 },
    { do: 'volume', level: 35 },
    { do: 'skip', part: 'intro' },
    { do: 'play' },
    { do: 'volume', muted: false },
    { do: 'audio', track: 'a2' },
    { do: 'subtitles', track: 'emb:4' },
    { do: 'subtitles', track: null },
  ]);
});

test('14.C20: the audio and subtitles panel has the two menus, marked as the device says, and Escape closes it first', async () => {
  const s = await open();
  await press('audio and subtitles');
  const panel = () => inControls().queryByRole('dialog', { name: 'audio and subtitles' });
  const rows = (menu: string) =>
    within(within(panel()!).getByRole('menu', { name: menu }))
      .getAllByRole('menuitemradio')
      .map((r) => [r.textContent, r.getAttribute('aria-checked')]);
  expect(rows('audio')).toEqual([
    ['English 5.1EAC3 · 5.1', 'false'],
    ['EnglishAAC · Stereo', 'true'],
    ['GermanAAC · Stereo', 'false'],
  ]);
  expect(rows('subtitles')).toEqual([
    ['off', 'true'],
    ['English', 'false'],
  ]);
  fireEvent.click(within(panel()!).getByRole('menuitem', { name: 'more languages' }));
  await settle();
  expect(rows('subtitles').map((r) => r[0])).toEqual(['off', 'English', 'French']);
  // Asked with this browser's caps, E-AC-3 added and not as one that plays
  // HLS by itself.
  const info = new URL(s.reads.find((u) => u.includes('/play/info'))!, 'http://x');
  const caps = info.searchParams.get('caps')!.split(',');
  expect(caps).toContain('eac3');
  expect(caps).not.toContain('native');
  await s.say('device', tv({ audio: 'a2', subtitle: 'side-fr' }));
  expect(rows('audio')[2][1]).toBe('true');
  expect(rows('subtitles').map((r) => r[1])).toEqual(['false', 'false', 'true']);
  await key('Escape');
  expect(panel()).toBeNull();
  expect(controls()).not.toBeNull();
  expect(document.activeElement).toBe(button('audio and subtitles'));
});

test('14.C20: a pressed control turns until the answer, after 50 ms, after 2.9 seconds, or for 3 seconds without one', async () => {
  const s = await open();
  const after = (ms: number) => () => new Promise<Response>((done) => setTimeout(() => done(json({ state: 'paused', positionSec: 1000 })), ms));
  for (const ms of [50, 2_900]) {
    s.to.answer = after(ms);
    await press('pause');
    expect(busy('pause')).toBe(true);
    const sent = s.asks.length;
    await press('pause');
    expect(s.asks).toHaveLength(sent);
    await pass(ms + 1);
    await settle();
    expect(busy('pause')).toBe(false);
    expect(notice()).toBeNull();
  }
  s.to.answer = () => 'never';
  await press('pause');
  await pass(2_900);
  expect(busy('pause')).toBe(true);
  expect(notice()).toBeNull();
  await pass(200);
  await settle();
  expect(busy('pause')).toBe(false);
  expect(notice()!.textContent).toContain("Living Room TV doesn't answer.");
  expect(s.asks.at(-1)!.signal.aborted).toBe(true);
  // At the foot of the controls, not over the bar.
  expect(controls()!.contains(notice())).toBe(true);
  // Newer word of the device takes it away.
  await pass(10);
  await s.say('device', tv());
  expect(notice()).toBeNull();
});

test('14.C20: the handle stays where it was let go until the device answers, then it is where the device says', async () => {
  const s = await open();
  let answer = (_: Response) => {};
  s.to.answer = () => new Promise<Response>((done) => (answer = done));
  await drag('position', 100, 200, 300);
  expect(asked(s)).toEqual([{ do: 'seek', positionSec: 300 }]);
  await pass(2_000);
  expect(slider('position').value).toBe('300');
  answer(json({ state: 'playing', positionSec: 305 }));
  await settle();
  expect(slider('position').value).toBe('305');
  await pass(2_000);
  expect(slider('position').value).toBe('307');
  // No answer: 3 seconds, then where the device says.
  s.to.answer = () => 'never';
  await s.say('device', tv());
  await drag('position', 1500);
  await pass(2_900);
  expect(slider('position').value).toBe('1500');
  await pass(200);
  await settle();
  expect(Number(slider('position').value)).toBeGreaterThanOrEqual(1003);
  expect(Number(slider('position').value)).toBeLessThan(1010);
});

test('14.C20: a drag that ends where it began asks nothing, and the handle goes on with the device', async () => {
  const s = await open();
  const el = slider('position');
  const from = Number(el.value);
  finger('pointerdown', el, 1);
  for (const value of [1300, from]) fireEvent.input(el, { target: { value: String(value) } });
  // Another finger let go is not this drag's end.
  finger('pointerup', document.body, 2);
  await pass(3_000);
  expect(Number(el.value)).toBe(from);
  // Let go off the slider, with no change.
  finger('pointerup', document.body, 1);
  await pass(5_000);
  await settle();
  expect(Number(el.value)).toBeGreaterThanOrEqual(from + 7);
  expect(s.asks).toHaveLength(0);
});

test('14.C20: a drag begun on another title is not sent, also where the pointer is let go before the change comes', async () => {
  const s = await open();
  const el = slider('position');
  finger('pointerdown', el, 1);
  fireEvent.input(el, { target: { value: '1300' } });
  await s.say('device', tv({ itemId: 'item-3', code: 'S01E03', positionSec: 5 }));
  fireEvent.input(el, { target: { value: '1400' } });
  finger('pointerup', el, 1);
  await act(async () => {
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
  expect(s.asks).toHaveLength(0);
  // And the next one, of this title, is.
  await drag('position', 30);
  expect(asked(s)).toEqual([{ do: 'seek', positionSec: 30 }]);
});

/** Answers held back and given by hand, the oldest first. */
function hold(s: ReturnType<typeof servers>) {
  const waiting: ((r: Response) => void)[] = [];
  s.to.answer = () => new Promise<Response>((done) => waiting.push(done));
  return async (r: Response = json({ state: 'playing', positionSec: 1010 })) => {
    waiting.shift()!(r);
    await settle();
  };
}

test('14.C20: an answer older than the newest word of the device counts for nothing: a pause made at the TV', async () => {
  const s = await open();
  const answer = hold(s);
  await press('forward 10 seconds');
  // The TV did it, then the person there paused: that word is here first.
  await pass(1_000);
  await s.say('device', tv({ state: 'paused', positionSec: 1250 }));
  await answer();
  expect(texts('.cc-time')[0]).toBe('20:50');
  await pass(20_000);
  expect(texts('.cc-time')[0]).toBe('20:50');
});

test('14.C20: an answer older than the newest word counts for nothing: the next episode that is known already', async () => {
  const s = await open([tv({ positionSec: 1980 })]);
  const answer = hold(s);
  await press('forward 10 seconds');
  await pass(10);
  await s.say('device', tv({ itemId: 'item-3', code: 'S01E03', positionSec: 2 }));
  await answer(json({ state: 'playing', positionSec: 1990 }));
  expect(texts('.cc-time')[0]).toBe('0:02');
});

test('14.C20: an answer older than the newest word counts for nothing: a level set at the TV', async () => {
  const s = await open();
  const answer = hold(s);
  fireEvent.input(slider('volume'), { target: { value: '30' } });
  await settle();
  await pass(10);
  await s.say('device', tv({ volume: 65 }));
  await answer();
  expect(slider('volume').value).toBe('65');
});

test('14.C20: refusals say what the bar says; not_now and too many asks say nothing', async () => {
  const s = await open();
  for (const [answer, words] of [
    [refused('cannot_play'), "Living Room TV can't play this title."],
    [refused('needs_click'), 'Living Room TV needs a click first.'],
    [refused('not_now'), null],
    [() => json({ error: 'too_many_asks' }, 429), null],
    [() => json({ error: 'device_gone' }, 404), "Living Room TV doesn't answer."],
  ] as const) {
    s.to.answer = answer;
    await press('pause');
    if (words) expect(notice()!.textContent).toContain(words);
    else expect(notice()).toBeNull();
  }
  expect(s.asks).toHaveLength(5);
  fireEvent.click(inControls().getByRole('button', { name: 'dismiss' }));
  await settle();
  expect(notice()).toBeNull();
});

test('14.C20: a refused 5.1 track is asked once more as its stereo twin, and a refused track says nothing', async () => {
  const s = await open([tv({ audio: 'a2' })]);
  s.to.answer = refused('cannot_play');
  await press('audio and subtitles');
  fireEvent.click(inControls().getByRole('menuitemradio', { name: /English 5.1/ }));
  await settle();
  expect(asked(s)).toEqual([
    { do: 'audio', track: 'a0' },
    { do: 'audio', track: 'a1' },
  ]);
  expect(notice()).toBeNull();
  // The mark stays with what plays.
  expect(inControls().getByRole('menuitemradio', { name: /German/ }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(inControls().getByRole('menuitemradio', { name: 'off' }));
  await settle();
  expect(notice()).toBeNull();
});

test('14.C20: presses on forward wait their turn, ten at most, and are dropped when one is refused', async () => {
  const s = await open();
  let answer = (_: Response) => {};
  s.to.answer = () => new Promise<Response>((done) => (answer = done));
  for (let i = 0; i < 14; i++) await press('forward 10 seconds');
  expect(s.asks).toHaveLength(1);
  for (let i = 0; i < 14; i++) {
    answer(json({ state: 'playing', positionSec: 1000 + 10 * (i + 1) }));
    await settle();
  }
  expect(s.asks).toHaveLength(11);
  for (let i = 0; i < 4; i++) await press('forward 10 seconds');
  answer(json({ error: 'device_refused', reason: 'not_now' }, 409));
  await settle();
  expect(s.asks).toHaveLength(12);
  expect(busy('forward 10 seconds')).toBe(false);
});

test("14.C20: the player's keys, with its steps; a focused slider or button keeps its own", async () => {
  const s = await open();
  await key(' ');
  await key('ArrowLeft');
  await key('ArrowRight');
  await key('ArrowUp');
  await pass(600);
  await key('ArrowDown');
  await pass(600);
  await key('m');
  expect(asked(s)).toEqual([
    { do: 'pause' },
    { do: 'back' },
    { do: 'forward' },
    { do: 'volume', level: 90 },
    { do: 'volume', level: 80 },
    { do: 'volume', muted: true },
  ]);
  s.asks.length = 0;
  await pass(600);
  // A button's space is its own click, a slider's arrows are its own steps.
  await key(' ', {}, button('stop'));
  await key('ArrowRight', {}, slider('volume'));
  await key('ArrowUp', {}, slider('volume'));
  expect(s.asks).toHaveLength(0);
  // On the seek bar an arrow is a step of the seek bar's.
  await s.say('device', tv());
  await key('ArrowRight', {}, slider('position'));
  expect(asked(s)).toEqual([{ do: 'seek', positionSec: 1010 }]);
});

test('14.C20: while the device is muted, up is a step over the level it has, down asks nothing', async () => {
  const s = await open([tv({ muted: true, volume: 80 })]);
  // What shows while it is muted: nothing on the slider.
  expect(slider('volume').value).toBe('0');
  await key('ArrowDown');
  expect(s.asks).toHaveLength(0);
  let answer = (_: Response) => {};
  s.to.answer = () => new Promise<Response>((done) => (answer = done));
  await key('ArrowUp');
  expect(asked(s)).toEqual([{ do: 'volume', level: 90 }]);
  expect(slider('volume').value).toBe('90');
  answer(json({ state: 'playing', positionSec: 1010 }));
  await settle();
  // The level it took counts until the device is heard of: down steps from it.
  await pass(600);
  await key('ArrowDown');
  expect(asked(s).at(-1)).toEqual({ do: 'volume', level: 80 });
});

test('14.C20: a held key asks for the next step only when the one before is answered', async () => {
  const s = await open();
  let answer = (_: Response) => {};
  s.to.answer = () => new Promise<Response>((done) => (answer = done));
  await key('ArrowRight');
  for (let i = 0; i < 5; i++) await key('ArrowRight', { repeat: true });
  answer(json({ state: 'playing', positionSec: 1010 }));
  await settle();
  expect(s.asks).toHaveLength(1);
  await key('ArrowRight', { repeat: true });
  expect(s.asks).toHaveLength(2);
});

test('14.C20: a held Enter presses every button once; back and forward alone go on with it', async () => {
  const s = await open([tv({ part: 'intro' }), TABLET]);
  await press('audio and subtitles');
  // Whether the browser would click the button for this key down.
  const clicks = (on: Element, repeat: boolean, k = 'Enter') => fireEvent.keyDown(on, { key: k, repeat });
  const once = [
    ...['close', 'devices', 'previous episode', 'pause', 'next episode', 'skip intro', 'audio and subtitles', 'volume, 80%', 'stop'].map(
      (name) => button(name),
    ),
    inControls().getByRole('menuitemradio', { name: /German/ }),
    inControls().getByRole('menuitem', { name: 'more languages' }),
  ];
  for (const el of once) {
    expect(clicks(el, false)).toBe(true);
    expect(clicks(el, true)).toBe(false);
  }
  // Only Enter clicks: another key held down is left as it is.
  expect(clicks(button('pause'), true, 'a')).toBe(true);
  for (const name of ['back 10 seconds', 'forward 10 seconds']) {
    expect(clicks(button(name), false)).toBe(true);
    expect(clicks(button(name), true)).toBe(true);
  }
  s.to.answer = () => 'never';
  await press('forward 10 seconds');
  expect(clicks(button('forward 10 seconds'), true)).toBe(false);
  await key('Escape');
  await press('devices');
  const row = within(screen.getByRole('dialog', { name: 'devices' })).getByRole('button', { name: /Sprite Fright/ });
  expect(clicks(row, true)).toBe(false);
  // The bar's own three: held on close, Enter opens nothing again.
  await key('Escape', {}, screen.getByRole('dialog', { name: 'devices' }));
  await press('close');
  await pass(100);
  await settle();
  expect(controls()).toBeNull();
  for (const name of [/on Living Room TV/, 'devices', 'pause']) {
    const el = within(bar()!).getByRole('button', { name });
    expect(clicks(el, false)).toBe(true);
    expect(clicks(el, true)).toBe(false);
  }
});

test('14.C20: a held space asks once, also after its answer is there', async () => {
  const s = await open();
  await key(' ');
  expect(asked(s)).toEqual([{ do: 'pause' }]);
  for (let i = 0; i < 3; i++) await key(' ', { repeat: true });
  expect(s.asks).toHaveLength(1);
});

/** Closes the controls and lets their step back happen. */
async function leave() {
  await press('close');
  await pass(100);
  await settle();
}
const inBar = (name: string) => within(bar()!).getByRole('button', { name });

test('14.C20: one ask is out at a time, also over a close and a reopening, and from the bar', async () => {
  const s = await open();
  const answer = hold(s);
  await press('forward 10 seconds');
  await leave();
  // The bar's button waits its turn.
  fireEvent.click(inBar('pause'));
  await settle();
  expect(inBar('pause').getAttribute('aria-busy')).toBe('true');
  await openControls();
  await press('back 10 seconds');
  expect(asked(s)).toEqual([{ do: 'forward' }]);
  expect(busy('back 10 seconds')).toBe(true);
  await answer();
  expect(asked(s)).toEqual([{ do: 'forward' }, { do: 'pause' }]);
  await answer();
  expect(asked(s)).toEqual([{ do: 'forward' }, { do: 'pause' }, { do: 'back' }]);
  await answer();
  // And the controls' ask holds the bar's up.
  await press('forward 10 seconds');
  await leave();
  fireEvent.click(inBar('pause'));
  await settle();
  expect(s.asks).toHaveLength(4);
  await answer();
  expect(asked(s).at(-1)).toEqual({ do: 'pause' });
  await answer();
  expect(inBar('pause').getAttribute('aria-busy')).toBeNull();
});

test("14.C20: a press of the bar's button that waits is given up as soon as it says something else", async () => {
  const s = await open();
  const answer = hold(s);
  await press('forward 10 seconds');
  await leave();
  fireEvent.click(inBar('pause'));
  await settle();
  // Paused at the TV, and playing again before the turn comes.
  await s.say('device', tv({ state: 'paused' }));
  expect(inBar('play').getAttribute('aria-busy')).toBeNull();
  await s.say('device', tv());
  await answer();
  expect(asked(s)).toEqual([{ do: 'forward' }]);
  // And where the bar turns to another device before the turn.
  await openControls();
  await press('forward 10 seconds');
  await leave();
  fireEvent.click(inBar('pause'));
  await settle();
  await s.say('device', { ...TABLET, playing: { ...TABLET.playing!, state: 'playing', startedAt: '2026-11-15T21:00:00Z' } });
  await answer();
  expect(asked(s)).toEqual([{ do: 'forward' }, { do: 'forward' }]);
});

const pickSurround = async () => {
  await press('audio and subtitles');
  fireEvent.click(inControls().getByRole('menuitemradio', { name: /English 5.1/ }));
  await settle();
};

test('14.C20: a 5.1 twin goes with its press: not asked once the controls are closed or the device has no connection', async () => {
  const cases: [string, (s: Awaited<ReturnType<typeof open>>) => Promise<void>][] = [
    [
      'closed',
      async () => {
        await key('Escape');
        await leave();
      },
    ],
    [
      'closed, and on to the next episode',
      async (s) => {
        await key('Escape');
        await leave();
        await s.say('device', tv({ itemId: 'item-3', code: 'S01E03', audio: 'a2' }));
      },
    ],
    ['no connection', (s) => s.say('device', tv({ audio: 'a2' }, { connected: false }))],
  ];
  for (const [why, happens] of cases) {
    const s = await open([tv({ audio: 'a2' })]);
    const answer = hold(s);
    await pickSurround();
    await happens(s);
    await answer(refused('cannot_play')());
    expect(asked(s), why).toEqual([{ do: 'audio', track: 'a0' }]);
    cleanup();
    await pass(100);
    window.history.replaceState(null, '');
  }
});

test('14.C20: stop goes out next, before ten steps that wait, and they are not asked', async () => {
  const s = await open();
  s.to.answer = () => new Promise<Response>((done) => setTimeout(() => done(json({ state: 'playing', positionSec: 1010 })), 2_900));
  for (let i = 0; i < 11; i++) await press('forward 10 seconds');
  await press('stop');
  await pass(2_900);
  await settle();
  expect(asked(s)).toEqual([{ do: 'forward' }, { do: 'stop' }]);
  await pass(10_000);
  expect(s.asks).toHaveLength(2);
});

test('14.C20: a play that waits goes as the TV says it plays: a pause made there stays', async () => {
  const s = await open([tv({ state: 'paused' })]);
  const answer = hold(s);
  await press('forward 10 seconds');
  await press('forward 10 seconds');
  await press('play');
  // Played and paused again with the TV's own remote.
  await s.say('device', tv({ state: 'playing' }));
  expect(busy('pause')).toBe(false);
  await pass(1_000);
  await s.say('device', tv({ state: 'paused' }));
  await answer();
  await answer();
  expect(asked(s)).toEqual([{ do: 'forward' }, { do: 'forward' }]);
});

test('14.C20: the newest drag is the last place: a drag, a step, a second drag', async () => {
  const s = await open();
  const answer = hold(s);
  await press('pause');
  await drag('position', 300);
  await press('forward 10 seconds');
  await drag('position', 1500);
  await answer();
  await answer();
  expect(asked(s)).toEqual([{ do: 'pause' }, { do: 'seek', positionSec: 1500 }]);
});

const soundButton = () => press(/^volume, /);
const level = async (to: number) => {
  fireEvent.input(slider('volume'), { target: { value: String(to) } });
  await settle();
};

test('14.C20: a level and then mute: the level goes at once, then the mute', async () => {
  const s = await open();
  const answer = hold(s);
  await level(30);
  await answer();
  // Too soon for the next level by itself.
  await level(50);
  expect(s.asks).toHaveLength(1);
  await soundButton();
  expect(asked(s).at(-1)).toEqual({ do: 'volume', level: 50 });
  await answer();
  expect(asked(s).at(-1)).toEqual({ do: 'volume', muted: true });
});

test('14.C20: the sound that waits stays over next, over closing and over no answer; a level after mute unmutes', async () => {
  const sound = [
    { do: 'volume', level: 40 },
    { do: 'volume', muted: true },
  ];
  const cases: [string, () => Promise<void>, Response | undefined, unknown[]][] = [
    ['next', () => press('next episode'), undefined, [{ do: 'next' }, ...sound]],
    ['closed', leave, undefined, sound],
    ['not answered', async () => {}, json({ error: 'device_gone' }, 404), sound],
  ];
  for (const [why, then, first, after] of cases) {
    const s = await open();
    const answer = hold(s);
    await press('forward 10 seconds');
    await level(40);
    await soundButton();
    await then();
    await answer(first);
    for (let i = 1; i < after.length; i++) await answer();
    expect(asked(s), why).toEqual([{ do: 'forward' }, ...after]);
    await answer();
    cleanup();
    await pass(100);
    window.history.replaceState(null, '');
  }
  const s = await open();
  const answer = hold(s);
  await press('forward 10 seconds');
  await soundButton();
  await level(40);
  await answer();
  await answer();
  expect(asked(s)).toEqual([{ do: 'forward' }, { do: 'volume', level: 40 }]);
});

test('14.C20: what waits for a closed controls is dropped with the connection to the device, and with the account', async () => {
  offered.config = { oidcIssuer: 'https://id.example.org', oidcClientId: { web: 'chino' }, features: {} };
  const other = `header.${btoa(JSON.stringify({ sub: 'sam' }))}.signature`;
  const cases: [string, (s: Awaited<ReturnType<typeof open>>) => Promise<void>][] = [
    [
      'no connection',
      async (s) => {
        await leave();
        await s.say('device', tv({}, { connected: false }));
        await s.say('device', tv());
      },
    ],
    [
      'another account',
      async () => {
        await act(async () => {
          window.dispatchEvent(
            new StorageEvent('storage', { key: 'oidc.user:https://id.example.org:chino', newValue: JSON.stringify({ access_token: other }) }),
          );
        });
        await settle();
        await pass(100);
      },
    ],
  ];
  for (const [why, happens] of cases) {
    const s = await open();
    const answer = hold(s);
    await press('forward 10 seconds');
    await level(40);
    await soundButton();
    await happens(s);
    await answer();
    await pass(1_000);
    expect(asked(s), why).toEqual([{ do: 'forward' }]);
    cleanup();
    await pass(100);
    window.history.replaceState(null, '');
  }
});

test("14.C20: the person's own pause at the TV while an ask is out; then the button asks what it says", async () => {
  const s = await open();
  let answer = (_: Response) => {};
  s.to.answer = () => new Promise<Response>((done) => (answer = done));
  await press('pause');
  await s.say('device', tv({ state: 'paused' }));
  expect(inControls().getByText('paused on Living Room TV')).toBeTruthy();
  expect(busy('play')).toBe(true);
  await press('play');
  expect(s.asks).toHaveLength(1);
  answer(json({ error: 'device_refused', reason: 'not_now' }, 409));
  await settle();
  await press('play');
  expect(asked(s)).toEqual([{ do: 'pause' }, { do: 'play' }]);
});

test('14.C20: a press that began as the button said pause and ends as it says play asks nothing', async () => {
  const s = await open();
  fireEvent.pointerDown(button('pause'));
  await s.say('device', tv({ state: 'paused' }));
  await press('play');
  expect(s.asks).toHaveLength(0);
  fireEvent.pointerDown(button('forward 10 seconds'));
  await s.say('device', tv({ itemId: 'item-3', code: 'S01E03' }));
  await press('forward 10 seconds');
  expect(s.asks).toHaveLength(0);
});

test('14.C20: the device goes on to the next episode: they stay, with its title, and what waited for the one before is not sent', async () => {
  const s = await open();
  let answer = (_: Response) => {};
  s.to.answer = () => new Promise<Response>((done) => (answer = done));
  await press('forward 10 seconds');
  await press('forward 10 seconds');
  await press('pause');
  await s.say('device', tv({ itemId: 'item-3', code: 'S01E03', positionSec: 0 }));
  expect(inControls().getByText('S01E03 · Name 3')).toBeTruthy();
  expect(controls()!.querySelector('img')!.getAttribute('src')).toBe('/api/v1/items/item-3/poster?stream=st');
  // The last of the three episodes: no next.
  expect(maybe('next episode')).toBeNull();
  answer(json({ state: 'playing', positionSec: 1010 }));
  await settle();
  expect(asked(s)).toEqual([{ do: 'forward' }, { do: 'pause' }]);
});

test('14.C20: they close as their device stops or leaves, also where the bar goes on with another, and stay closed as it comes back', async () => {
  for (const leave of [
    ['device', tv(null)],
    ['gone', { ref: 'd_tv' }],
  ] as const) {
    const s = await open([tv(), TABLET]);
    expect(controls()).not.toBeNull();
    await s.say(leave[0], leave[1]);
    await pass(100);
    await settle();
    expect(controls()).toBeNull();
    expect(within(bar()!).getByText("paused on Alex's tablet")).toBeTruthy();
    expect(document.activeElement).toBe(within(bar()!).getByRole('button', { name: /Alex's tablet/ }));
    await s.say('device', tv());
    expect(controls()).toBeNull();
    expect(s.asks).toHaveLength(0);
    cleanup();
    await pass(100);
    window.history.replaceState(null, '');
  }
});

test('14.C20: another device beginning meanwhile turns nothing: a press reaches the device they are about', async () => {
  const s = await open();
  await s.say('device', { ...TABLET, playing: { ...TABLET.playing!, state: 'playing', startedAt: '2026-11-15T20:00:00Z' } });
  expect(within(bar()!).getByText("playing on Alex's tablet")).toBeTruthy();
  expect(controls()!.getAttribute('aria-label')).toBe('Pioneer One — S01E02');
  await press('pause');
  expect(s.asks.map((a) => a.url)).toEqual(['/api/v1/me/devices/d_tv/ask']);
});

test('14.C20: they turn to another device only where the person chooses it in their list', async () => {
  const s = await open([tv(), TABLET]);
  await press('devices');
  const list = () => screen.queryByRole('dialog', { name: 'devices' });
  expect(controls()!.contains(list())).toBe(true);
  await key('Escape', {}, list()!);
  expect(list()).toBeNull();
  expect(controls()).not.toBeNull();
  expect(document.activeElement).toBe(button('devices'));
  await press('devices');
  fireEvent.click(within(list()!).getByRole('button', { name: /Sprite Fright/ }));
  await settle();
  expect(list()).toBeNull();
  expect(controls()!.getAttribute('aria-label')).toBe('Sprite Fright');
  await press('play');
  expect(s.asks.map((a) => a.url)).toEqual(['/api/v1/me/devices/d_tablet/ask']);
});

test('14.C20: without a title told, the line and the buttons alone', async () => {
  await open([tv({ title: null, code: null, itemId: null, positionSec: null, durationSec: null })]);
  expect(inControls().queryByRole('heading')).toBeNull();
  expect(inControls().queryByRole('slider', { name: 'position' })).toBeNull();
  expect(controls()!.querySelector('img')).toBeNull();
  expect(inControls().getByText('playing on Living Room TV')).toBeTruthy();
  for (const name of ['back 10 seconds', 'pause', 'forward 10 seconds', 'stop']) expect(button(name)).toBeTruthy();
});

test('14.C20: an extra has no tracks, marks or neighbours, and nothing of them is read', async () => {
  const s = await open([tv({ extraId: 'extra-1', code: null })]);
  expect(maybe('audio and subtitles')).toBeNull();
  expect(maybe('next episode')).toBeNull();
  expect(controls()!.querySelector('[data-segment]')).toBeNull();
  expect(s.reads.filter((u) => u.includes('/items/') && !u.includes('/poster'))).toEqual([]);
});

test('14.C20: an extra is another title than its film: a drag begun on it, a press and a wait are not for the film', async () => {
  const s = await open([tv({ extraId: 'extra-1', code: null })]);
  let answer = (_: Response) => {};
  s.to.answer = () => new Promise<Response>((done) => (answer = done));
  const el = slider('position');
  finger('pointerdown', el, 1);
  fireEvent.input(el, { target: { value: '1300' } });
  // The film of the same id plays now.
  await s.say('device', tv());
  fireEvent.input(el, { target: { value: '1400' } });
  await act(async () => {
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
  expect(s.asks).toHaveLength(0);
  // A press begun on the extra's button asks nothing of the film.
  await s.say('device', tv({ extraId: 'extra-1', code: null }));
  fireEvent.pointerDown(button('forward 10 seconds'));
  await s.say('device', tv());
  await press('forward 10 seconds');
  expect(s.asks).toHaveLength(0);
  // What waits for the extra goes as the film plays.
  await s.say('device', tv({ extraId: 'extra-1', code: null }));
  await press('forward 10 seconds');
  await press('forward 10 seconds');
  await s.say('device', tv());
  answer(json({ state: 'playing', positionSec: 1010 }));
  await settle();
  expect(asked(s)).toEqual([{ do: 'forward' }]);
});

test('14.C20: a film has no episode line and no neighbours; the first episode no previous, the last no next', async () => {
  const film = await open([tv({ code: null, title: 'Sintel' })], (s) => (s.to.movie = true));
  expect(inControls().getByRole('heading', { name: 'Sintel' })).toBeTruthy();
  expect(controls()!.querySelector('.cc-episode')).toBeNull();
  expect(maybe('previous episode')).toBeNull();
  expect(maybe('next episode')).toBeNull();
  expect(film.reads.some((u) => u.includes('/series/'))).toBe(false);
  cleanup();
  await pass(100);
  window.history.replaceState(null, '');
  const s = await open([tv({ itemId: 'item-1', code: 'S01E01' })]);
  expect(maybe('previous episode')).toBeNull();
  expect(button('next episode')).toBeTruthy();
  await s.say('device', tv({ itemId: 'item-3', code: 'S01E03' }));
  expect(button('previous episode')).toBeTruthy();
  expect(maybe('next episode')).toBeNull();
});

test("14.C20: a control the device can't do is left out; play and pause stay and are off", async () => {
  await open([tv({}, { can: ['seek'] })]);
  for (const name of ['back 10 seconds', 'forward 10 seconds', 'previous episode', 'next episode', 'audio and subtitles', 'volume, 80%', 'stop']) {
    expect(maybe(name)).toBeNull();
  }
  expect(inControls().queryByRole('slider', { name: 'volume' })).toBeNull();
  expect(off('pause')).toBe(true);
});

test('14.C20: without a level told there is no volume', async () => {
  const s = await open([tv({ volume: null })]);
  expect(maybe(/volume/)).toBeNull();
  await key('ArrowUp');
  await key('m');
  expect(s.asks).toHaveLength(0);
});

test('14.C20: a server that names no renditions: no audio rows, the subtitles as they are', async () => {
  await open([tv()], (s) => (s.to.audio = AUDIO.map(({ rendition: _, ...t }) => t)));
  await press('audio and subtitles');
  expect(inControls().queryByRole('menu', { name: 'audio' })).toBeNull();
  expect(inControls().getByRole('menu', { name: 'subtitles' })).toBeTruthy();
});

test('14.C20: with no connection to the device the buttons are off but devices and close, and the line stands', async () => {
  const s = await open();
  await s.say('device', tv({}, { connected: false }));
  expect(inControls().getByText('no connection to Living Room TV')).toBeTruthy();
  for (const name of ['previous episode', 'back 10 seconds', 'pause', 'forward 10 seconds', 'next episode', 'audio and subtitles', 'volume, 80%', 'stop']) {
    expect(off(name)).toBe(true);
  }
  expect(off('devices')).toBe(false);
  expect(off('close')).toBe(false);
  expect(slider('position').disabled).toBe(true);
  expect(slider('volume').disabled).toBe(true);
  const stands = texts('.cc-time')[0];
  await pass(20_000);
  expect(texts('.cc-time')[0]).toBe(stands);
  await key(' ');
  await key('ArrowRight');
  expect(s.asks).toHaveLength(0);
});

test('14.C20: with no connection to the server the bar goes after 10 seconds; the controls stay as they are, off, and say so', async () => {
  const s = await open();
  s.devices.refuse = () => 'down';
  s.devices.last().close();
  await settle();
  await pass(11_000);
  await settle();
  expect(bar()).toBeNull();
  expect(controls()).not.toBeNull();
  expect(notice()!.textContent).toContain("Can't reach the server.");
  expect(controls()!.contains(notice())).toBe(true);
  expect(off('pause')).toBe(true);
  expect(off('close')).toBe(false);
  const stands = texts('.cc-time')[0];
  await pass(5_000);
  expect(texts('.cc-time')[0]).toBe(stands);
  // Back by itself, and what hello says counts.
  s.devices.refuse = null;
  await pass(10_000);
  await settle();
  await s.hello([tv({ state: 'paused', positionSec: 1500 })]);
  expect(notice()).toBeNull();
  expect(off('play')).toBe(false);
  expect(texts('.cc-time')[0]).toBe('25:00');
  expect(bar()).not.toBeNull();
});

test('14.C20: what hello says after the server was away counts: a device that plays nothing closes them', async () => {
  const s = await open();
  s.devices.refuse = () => 'down';
  s.devices.last().close();
  await settle();
  await pass(11_000);
  s.devices.refuse = null;
  await pass(10_000);
  await settle();
  await s.hello([tv(null)]);
  await pass(100);
  expect(controls()).toBeNull();
});

test('14.C20: they close as another account signs in in another tab', async () => {
  offered.config = { oidcIssuer: 'https://id.example.org', oidcClientId: { web: 'chino' }, features: {} };
  const s = await open();
  expect(controls()).not.toBeNull();
  const other = `header.${btoa(JSON.stringify({ sub: 'sam' }))}.signature`;
  await act(async () => {
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'oidc.user:https://id.example.org:chino', newValue: JSON.stringify({ access_token: other }) }),
    );
  });
  await settle();
  await pass(100);
  expect(controls()).toBeNull();
  expect(s.asks).toHaveLength(0);
  expect(TOKEN).not.toBe(other);
});

test('14.C20: they close as this tab is another account, and nothing that waited is asked', async () => {
  const signedIn = useAuth();
  const was = signedIn.user;
  const s = await open();
  const answer = hold(s);
  await press('forward 10 seconds');
  await level(40);
  try {
    signedIn.user = { access_token: `header.${btoa(JSON.stringify({ sub: 'sam' }))}.signature` };
    s.view.rerender(<Harness />);
    await settle();
    await pass(100);
    expect(controls()).toBeNull();
    await answer();
    await pass(1_000);
    expect(asked(s)).toEqual([{ do: 'forward' }]);
  } finally {
    signedIn.user = was;
  }
});

test('14.C20: a page without the bar, zap, closes them, and what waited is not asked', async () => {
  const s = await open();
  const answer = hold(s);
  await press('forward 10 seconds');
  await press('forward 10 seconds');
  s.view.rerender(<Harness zap />);
  await settle();
  await pass(100);
  expect(controls()).toBeNull();
  expect(bar()).toBeNull();
  await answer();
  expect(asked(s)).toEqual([{ do: 'forward' }]);
});

test('14.C20: closed, or with the whole page gone, what waited is not asked', async () => {
  for (const gone of [leave, async () => cleanup()]) {
    const s = await open();
    const answer = hold(s);
    await press('forward 10 seconds');
    await press('forward 10 seconds');
    await gone();
    await answer();
    await pass(1_000);
    expect(asked(s)).toEqual([{ do: 'forward' }]);
    cleanup();
    await pass(100);
    window.history.replaceState(null, '');
  }
});

test('14.C20: what waits is not asked once the device or the server had no connection', async () => {
  const device = await open();
  let answer = hold(device);
  await press('forward 10 seconds');
  await press('forward 10 seconds');
  await device.say('device', tv({}, { connected: false }));
  await device.say('device', tv());
  await answer();
  expect(asked(device)).toEqual([{ do: 'forward' }]);
  cleanup();
  await pass(100);
  window.history.replaceState(null, '');

  const server = await open();
  answer = hold(server);
  server.devices.refuse = () => 'down';
  server.devices.last().close();
  await settle();
  // Still shown as it was: the ask is out as the server counts as lost.
  await pass(9_000);
  await press('forward 10 seconds');
  await press('forward 10 seconds');
  await pass(2_000);
  await settle();
  await answer();
  expect(asked(server)).toEqual([{ do: 'forward' }]);
});

test('14.C20: the answer to next, previous and stop says nothing of where the title is', async () => {
  const s = await open();
  s.to.answer = () => json({ state: 'playing', positionSec: 5 });
  for (const name of ['next episode', 'previous episode', 'stop']) {
    await press(name);
    expect(texts('.cc-time')[0], name).toBe('16:40');
  }
  await press('forward 10 seconds');
  expect(texts('.cc-time')[0]).toBe('0:05');
});

test("14.C20: the keys are the panel's and the list's while those are open", async () => {
  const s = await open([tv(), TABLET]);
  const player = async (on: Element) => {
    for (const k of [' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'm']) await key(k, {}, on);
  };
  await press('audio and subtitles');
  await player(inControls().getByRole('dialog', { name: 'audio and subtitles' }));
  await key('Escape');
  await press('devices');
  await player(screen.getByRole('dialog', { name: 'devices' }));
  expect(s.asks).toHaveLength(0);
});

test('14.C20: a key with a modifier asks nothing', async () => {
  const s = await open();
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
    for (const k of [' ', 'ArrowRight', 'ArrowUp', 'm']) await key(k, { [modifier]: true });
    await key('Escape', { [modifier]: true });
  }
  expect(controls()).not.toBeNull();
  expect(s.asks).toHaveLength(0);
});

test('14.C20: a tab seen again is not told at once that the server is lost', async () => {
  const s = await open();
  s.devices.refuse = () => 'down';
  s.devices.last().close();
  await settle();
  await pass(9_500);
  await setVisibility('hidden');
  await setVisibility('visible');
  await pass(1_000);
  await settle();
  // Lost by now, as the bar that is gone says.
  expect(bar()).toBeNull();
  expect(notice()).toBeNull();
  await pass(1_500);
  await settle();
  expect(notice()!.textContent).toContain("Can't reach the server.");
});

test('14.C20: as the device goes on, the tracks of the title before are not offered while the new ones are read', async () => {
  const s = await open();
  expect(button('audio and subtitles')).toBeTruthy();
  s.to.hang = '/items/item-3';
  await s.say('device', tv({ itemId: 'item-3', code: 'S01E03' }));
  expect(maybe('audio and subtitles')).toBeNull();
});
