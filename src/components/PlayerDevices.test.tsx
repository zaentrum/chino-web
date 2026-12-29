// The player as the person's other devices ask it (spec/portal/people.md, A
// person's own devices; spec/chino/casting.md 14.7.6, 14.C14), against a
// stand-in server and hls.js: what is pressed, what is answered, what the
// controls show and what the beat says.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FakeHls, mediaStandIns } from '../test/hls';
import { emptyStorage, playServer } from '../test/playServer';
import { pass, setVisibility } from '../test/server';
import { devicesServer, HELLO } from '../test/devicesServer';
import { useDevices } from '../hooks/useDevices';
import { useCatalogEvents, CATALOG_UPDATED } from '../hooks/useCatalogEvents';
import { TOKEN } from '../test/auth';
import { PlayerPage } from './PlayerPage';

vi.mock('react-oidc-context', () => import('../test/auth'));
vi.mock('hls.js', async () => ({ default: (await import('../test/hls')).FakeHls }));
const offered = { devices: true, config: null as null | { oidcIssuer: string; oidcClientId: { web: string }; features: object } };
vi.mock('../lib/runtimeConfig', async (original) => ({
  ...(await original<typeof import('../lib/runtimeConfig')>()),
  devicesOffered: () => offered.devices,
  getRuntimeConfig: () => offered.config,
}));

beforeEach(async () => {
  vi.useFakeTimers();
  offered.devices = true;
  offered.config = null;
  FakeHls.instances = [];
  vi.stubGlobal('localStorage', emptyStorage());
  vi.stubGlobal('sessionStorage', emptyStorage());
  // One tab: no channel to another.
  vi.stubGlobal('BroadcastChannel', undefined);
  mediaStandIns();
  // A <track>'s cues, which jsdom has none of.
  Object.defineProperty(window.HTMLTrackElement.prototype, 'track', {
    configurable: true,
    get: () => Object.assign(new EventTarget(), { mode: 'hidden', activeCues: null }),
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await setVisibility('visible');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle() {
  for (let i = 0; i < 6; i++) await pass();
}

const INFO = {
  mode: 'packaged',
  duration_ms: 600_000,
  audio_tracks: [
    { index: 0, language: 'eng', codec: 'aac', channels: 2, default: true },
    { index: 1, language: 'deu', codec: 'aac', channels: 2 },
  ],
  subtitle_tracks: [{ index: 4, codec: 'subrip', language: 'fra' }],
};
const RENDITIONS = [
  { name: 'English', lang: 'en', groupId: 'a', url: '/api/v1/items/title-1/play/a0/index.m3u8' },
  { name: 'German', lang: 'de', groupId: 'a', url: '/api/v1/items/title-1/play/a1/index.m3u8' },
];

/** The servers: chino-api's sessions and devices, and the catalog's events. */
function servers() {
  const sessions = playServer();
  sessions.answer = (r) => {
    if (r.url.includes('/play/info')) return { body: INFO };
    if (r.url.endsWith('/subtitles')) return { body: { subtitles: [{ id: 'sub-de', lang: 'deu', url: '/api/v1/items/title-1/play/subs/sub-de.vtt', format: 'vtt' }] } };
    if (r.url.endsWith('/segments')) return { body: { segments: [{ kind: 'intro', start_ms: 0, end_ms: 90_000 }] } };
    return undefined;
  };
  const devices = devicesServer();
  const rest = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    String(url).startsWith('/api/v1/me/devices') ? devices.fetch(String(url), init) : rest(url, init),
  );
  const beats = () => sessions.asked.filter((r) => r.url.endsWith('/beat')).map((r) => r.body!);
  return { sessions, devices, beats };
}

/** The player with what the app mounts once beside it. */
function App() {
  useDevices();
  useCatalogEvents();
  return <PlayerPage itemId="title-1" />;
}

/** A video that plays at `currentTime`, and can be paused and played. */
function playingVideo(view: ReturnType<typeof render>, o: { paused?: boolean; currentTime?: number } = {}) {
  const video = view.container.querySelector('video') as HTMLVideoElement;
  const at = { paused: o.paused ?? false, currentTime: o.currentTime ?? 100, ended: false };
  Object.defineProperties(video, {
    ended: { configurable: true, get: () => at.ended },
    paused: { configurable: true, get: () => at.paused },
    currentTime: { configurable: true, get: () => at.currentTime, set: (v: number) => (at.currentTime = v) },
    readyState: { configurable: true, get: () => 4 },
  });
  video.pause = vi.fn(() => {
    at.paused = true;
    video.dispatchEvent(new Event('pause'));
  });
  video.play = vi.fn(async () => {
    at.paused = false;
    video.dispatchEvent(new Event('play'));
  });
  return { video, at };
}

/** `series`: the title is a series' first episode, with one after it. */
async function open(o: { paused?: boolean; currentTime?: number; hold?: string; series?: boolean } = {}) {
  const s = servers();
  if (o.series) {
    const usual = s.sessions.answer!;
    const episodes = [
      { id: 'title-1', episode_number: 1 },
      { id: 'title-2', episode_number: 2 },
    ];
    s.sessions.answer = (r) => {
      if (r.url === '/api/v1/items/title-1') return { body: { id: 'title-1', type: 'episode', parent_id: 'series-1', title: 'One' } };
      if (r.url === '/api/v1/series/series-1/episodes') return { body: { seasons: [{ season: 1, episodes }] } };
      return usual(r);
    };
  }
  if (o.hold) {
    const usual = s.sessions.answer!;
    s.sessions.answer = (r) => (r.url.endsWith(o.hold!) ? { until: new Promise(() => {}) } : usual(r));
  }
  const view = render(<App />);
  await settle();
  await pass(500);
  FakeHls.last.allAudioTracks = RENDITIONS;
  FakeHls.last.audioTracks = RENDITIONS;
  const v = playingVideo(view, o);
  await act(async () => {
    v.video.dispatchEvent(new Event('loadeddata'));
    v.video.dispatchEvent(new Event(v.at.paused ? 'pause' : 'play'));
    v.video.dispatchEvent(new Event('playing'));
  });
  s.devices.last().hello({ ...HELLO, arrived: Date.now() });
  await settle();
  let n = 0;
  const ask = async (act_: string, more: Record<string, unknown> = {}) => {
    s.devices.last().event('ask', { id: `ask-${++n}`, from: "Alex's phone", until: Date.now() + 3_000, do: act_, ...more });
    await settle();
    await pass(500);
    return s.devices.answers().at(-1)?.body;
  };
  return { ...s, view, ...v, ask };
}

test('the connection says who it is, shown, and what it can be asked, the bearer in the header', async () => {
  const s = await open();
  expect(s.devices.opened).toHaveLength(1);
  const [connection] = s.devices.opened;
  expect(connection.authorization).toBe(`Bearer ${TOKEN}`);
  expect(connection.body).toEqual({
    device: { id: expect.stringMatching(/^[0-9a-f]{32}$/), name: expect.any(String), kind: 'computer' },
    client: 'chino-web',
    shown: true,
    can: ['play', 'pause', 'seek', 'back', 'forward', 'skip', 'next', 'previous', 'audio', 'subtitles', 'volume', 'stop'],
  });
  // The catalog comes with it: no connection of its own.
  expect(s.sessions.asked.filter((r) => r.url === '/api/v1/events')).toEqual([]);
  const changed = vi.fn();
  window.addEventListener(CATALOG_UPDATED, changed);
  s.devices.last().event('catalog', {});
  await settle();
  await pass(1_500);
  expect(changed).toHaveBeenCalledTimes(1);
  window.removeEventListener(CATALOG_UPDATED, changed);
});

test('without features.devices: no connection, the catalog from its own route, and a beat as it was', async () => {
  offered.devices = false;
  const s = servers();
  const view = render(<App />);
  await settle();
  await pass(500);
  playingVideo(view);
  await pass(30_000);
  expect(s.devices.tries).toBe(0);
  expect(s.sessions.asked.some((r) => r.url === '/api/v1/events')).toBe(true);
  expect(s.beats()).toEqual([{ state: 'playing', positionSec: 100 }]);
});

test('paused from another device: the player pauses, answers, shows its controls with who asked, and says it at once', async () => {
  const s = await open();
  await pass(10_000);
  const before = s.beats().length;
  expect(await s.ask('pause')).toEqual({ done: true, state: 'paused', positionSec: 100 });
  expect(s.video.pause).toHaveBeenCalled();
  expect(s.devices.answers().at(-1)).toMatchObject({
    url: '/api/v1/me/devices/asks/ask-1',
    method: 'POST',
    authorization: `Bearer ${TOKEN}`,
    keepalive: true,
  });
  expect(s.view.container.querySelector('[data-chrome-zone]')!.className).toContain('opacity-100');
  expect(screen.getByRole('status', { name: '' }) && s.view.getAllByText("from Alex's phone")).toHaveLength(2);
  expect(s.beats().length).toBeGreaterThan(before);
  expect(s.beats().at(-1)).toMatchObject({ state: 'paused', positionSec: 100, rate: 1, volume: 100, muted: false, audio: 'a0', subtitle: null, part: 'intro' });
  expect(s.beats().at(-1)!.durationSec).toBe(600);
  // Longer while paused; gone with the controls.
  await pass(3_500);
  expect(s.view.queryAllByText("from Alex's phone")).toHaveLength(2);
  await pass(5_000);
  expect(s.view.queryAllByText("from Alex's phone")).toHaveLength(0);
});

test('a play the browser refuses without a click: needs_click, and the player stays paused as it was', async () => {
  const s = await open({ paused: true });
  s.video.play = vi.fn(async () => {
    throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
  });
  expect(await s.ask('play')).toEqual({ done: false, reason: 'needs_click' });
  expect(s.video.muted).toBe(false);
  expect(s.at.paused).toBe(true);
  expect(s.view.queryAllByText("from Alex's phone")).toHaveLength(0);
});

test('a refused play of a title the browser never started leaves it muted, as it was', async () => {
  const s = await open();
  s.video.play = vi.fn(async () => {
    throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
  });
  // The browser starts nothing by itself: muted, and the start button.
  s.at.paused = true;
  await act(async () => {
    s.video.dispatchEvent(new Event('loadedmetadata'));
  });
  await settle();
  expect(s.video.muted).toBe(true);
  expect(await s.ask('play')).toEqual({ done: false, reason: 'needs_click' });
  expect(s.video.muted).toBe(true);
});

test('seek, back, forward, skip and volume, each as the player does it', async () => {
  const s = await open({ currentTime: 40 });
  expect(await s.ask('skip', { part: 'recap' })).toEqual({ done: false, reason: 'not_now' });
  expect(await s.ask('skip', { part: 'intro' })).toEqual({ done: true, state: 'playing', positionSec: 90 });
  expect(await s.ask('seek', { positionSec: 200 })).toMatchObject({ done: true, positionSec: 200 });
  expect(await s.ask('back')).toMatchObject({ positionSec: 190 });
  expect(await s.ask('forward')).toMatchObject({ positionSec: 200 });
  expect(await s.ask('seek', { positionSec: 4000 })).toMatchObject({ positionSec: 600 });
  expect(await s.ask('volume', { level: 30 })).toMatchObject({ done: true });
  expect(s.video.volume).toBeCloseTo(0.3);
  expect(await s.ask('volume', { muted: true })).toMatchObject({ done: true });
  expect(s.video.muted).toBe(true);
});

test('tracks by the names every app gives them; one the player does not have is cannot_play', async () => {
  const s = await open();
  expect(await s.ask('audio', { track: 'a1' })).toMatchObject({ done: true });
  expect(FakeHls.last.audioOption).toEqual({ lang: 'de' });
  expect(await s.ask('audio', { track: 'a7' })).toEqual({ done: false, reason: 'cannot_play' });
  expect(await s.ask('subtitles', { track: 'emb:4' })).toMatchObject({ done: true });
  expect(s.view.container.querySelector('track')?.id).toBe('emb-4');
  await pass(1_000);
  expect(s.beats().at(-1)!.subtitle).toBe('emb:4');
  expect(await s.ask('subtitles', { track: 'sub-de' })).toMatchObject({ done: true });
  expect(s.view.container.querySelector('track')?.id).toBe('sub-de');
  expect(await s.ask('subtitles', { track: null })).toMatchObject({ done: true });
  expect(s.view.container.querySelector('track')).toBeNull();
  expect(await s.ask('subtitles', { track: 'emb:9' })).toEqual({ done: false, reason: 'cannot_play' });
});

test('stop is answered with where the player stood', async () => {
  const s = await open();
  expect(await s.ask('stop')).toEqual({ done: true, positionSec: 100 });
});

test('a stream an admin stopped is refused with that, and stop leaves all the same', async () => {
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(3);
  const s = await open();
  s.sessions.answer = (r) => (r.url.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by: 'admin', name: 'Alex Urban' } } : undefined);
  await pass(30_000);
  await settle();
  expect(screen.getByRole('heading').textContent).toBe('this stream was stopped');
  expect(await s.ask('play')).toEqual({ done: false, reason: 'session_ended' });
  expect(back).not.toHaveBeenCalled();
  expect(await s.ask('stop')).toEqual({ done: true });
  expect(back).toHaveBeenCalled();
});

test('signed in as another account in another tab: the connection ends, and what comes is left', async () => {
  offered.config = { oidcIssuer: 'https://id.example.org', oidcClientId: { web: 'chino' }, features: {} };
  const s = await open();
  const other = `header.${btoa(JSON.stringify({ sub: 'sam' }))}.signature`;
  await act(async () => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'oidc.user:https://id.example.org:chino', newValue: JSON.stringify({ access_token: other }) }));
  });
  await settle();
  expect(s.devices.live()).toEqual([]);
  s.devices.last().event('ask', { id: 'late', from: "Alex's phone", until: Date.now() + 3_000, do: 'pause' });
  await settle();
  await pass(500);
  expect(s.video.pause).not.toHaveBeenCalled();
  expect(s.devices.answers()).toEqual([]);
});

test('14.C14: who asked goes along to the page of that episode alone, for that account, 20 seconds at most', async () => {
  const s = await open();
  expect(await s.ask('next')).toEqual({ done: false, reason: 'not_now' });
  const held = (more: object) =>
    window.sessionStorage.setItem(
      'chino:askedFrom',
      JSON.stringify({ from: "Alex's phone", item: 'title-1', account: 'anna', at: Date.now(), ...more }),
    );
  for (const [more, lines] of [
    [{ at: Date.now() - 19_000 }, 2],
    [{ at: Date.now() - 21_000 }, 0],
    [{ item: 'title-2' }, 0],
    [{ account: 'sam' }, 0],
  ] as const) {
    cleanup();
    held(more);
    const later = await open();
    expect(later.view.queryAllByText("from Alex's phone"), JSON.stringify(more)).toHaveLength(lines);
  }
  // Said once: the page loaded again says nothing.
  cleanup();
  held({});
  expect((await open()).view.queryAllByText("from Alex's phone")).toHaveLength(2);
  cleanup();
  expect((await open()).view.queryAllByText("from Alex's phone")).toHaveLength(0);
});

test('14.C14: after an ask that leaves the page every further one is not_now, until the page is shown again', async () => {
  vi.spyOn(window.history, 'back').mockImplementation(() => {});
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(3);
  for (const leaves of ['next', 'stop']) {
    cleanup();
    const s = await open({ series: true });
    expect(await s.ask(leaves)).toMatchObject({ done: true });
    for (const then of ['pause', 'play', 'stop', 'next']) {
      expect(await s.ask(then), `${leaves}, then ${then}`).toEqual({ done: false, reason: 'not_now' });
    }
    expect(s.video.pause).not.toHaveBeenCalled();
    // A page the browser kept and shows again takes them anew.
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await settle();
    s.devices.last().hello({ ...HELLO, arrived: Date.now() });
    await settle();
    expect(await s.ask('pause')).toMatchObject({ done: true, state: 'paused' });
  }
});

test('14.C14: a volume that needs a click leaves the player as it was, the level too', async () => {
  const s = await open();
  // The browser refused the sound at the start: the player plays muted.
  let muted = false;
  Object.defineProperty(s.video, 'muted', {
    configurable: true,
    get: () => muted,
    set: (m: boolean) => {
      muted = m;
      // As Chromium: sound without a click stops the video.
      if (!m) s.at.paused = true;
    },
  });
  s.video.play = vi.fn(async () => {
    if (!muted) throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
    s.at.paused = false;
    s.video.dispatchEvent(new Event('play'));
  });
  await act(async () => {
    s.video.dispatchEvent(new Event('loadedmetadata'));
  });
  await settle();
  expect([s.video.muted, s.at.paused]).toEqual([true, false]);
  for (const asked of [{ level: 10 }, { level: 10, muted: false }, { level: 0, muted: false }, { muted: false }]) {
    expect(await s.ask('volume', asked)).toEqual({ done: false, reason: 'needs_click' });
    expect([s.video.volume, s.video.muted, s.at.paused], JSON.stringify(asked)).toEqual([1, true, false]);
  }
});

test("14.C14: next opens the episode after, and holds who asked for that episode's page", async () => {
  const s = await open({ series: true });
  expect(await s.ask('next')).toEqual({ done: true, state: 'loading', positionSec: 0 });
  expect(JSON.parse(window.sessionStorage.getItem('chino:askedFrom')!)).toMatchObject({
    from: "Alex's phone",
    item: 'title-2',
    account: 'anna',
  });
});

test('14.C14: a key, a tap or a click in the player takes the line away, the controls stay', async () => {
  const s = await open();
  const chrome = () => s.view.container.querySelector('[data-chrome-zone]')!.className;
  for (const own of [() => new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }), () => new Event('pointerdown', { bubbles: true })]) {
    await s.ask('seek', { positionSec: 120 });
    expect(s.view.getAllByText("from Alex's phone")).toHaveLength(2);
    await act(async () => {
      s.view.container.querySelector('video')!.dispatchEvent(own());
    });
    expect(s.view.queryAllByText("from Alex's phone")).toHaveLength(0);
    expect(chrome()).toContain('opacity-100');
  }
});

test('14.C14: an ask brings the controls up where they had gone, and who asked goes with them', async () => {
  const s = await open();
  const chrome = () => s.view.container.querySelector('[data-chrome-zone]')!.className;
  await pass(10_000);
  expect(chrome()).toContain('opacity-0');
  await s.ask('seek', { positionSec: 120 });
  expect(chrome()).toContain('opacity-100');
  expect(s.view.getAllByText("from Alex's phone")).toHaveLength(2);
  await pass(10_000);
  expect(chrome()).toContain('opacity-0');
  expect(s.view.queryAllByText("from Alex's phone")).toHaveLength(0);
});

test('14.C14: an ask of a sender without a name reads "from another device"', async () => {
  const s = await open();
  for (const from of [null, '   ']) {
    await s.ask('seek', { positionSec: 120, from });
    expect(s.view.getAllByText('from another device')).toHaveLength(2);
    await pass(10_000);
  }
});

test('14.C14: a track asked for before the subtitles are read is not_now', async () => {
  const s = await open({ hold: '/subtitles' });
  expect(await s.ask('subtitles', { track: 'sub-de' })).toEqual({ done: false, reason: 'not_now' });
  expect(await s.ask('audio', { track: 'a7' })).toEqual({ done: false, reason: 'cannot_play' });
});

test('14.C14: a title that has ended is paused in the beat, and play is not_now', async () => {
  const s = await open();
  await pass(1_000);
  s.at.ended = true;
  s.at.paused = true;
  await act(async () => {
    s.video.dispatchEvent(new Event('pause'));
    // A browser that says it waits as the stream ends loads nothing.
    s.video.dispatchEvent(new Event('waiting'));
  });
  await pass(30_000);
  expect(s.beats().at(-1)!.state).toBe('paused');
  expect(await s.ask('play')).toEqual({ done: false, reason: 'not_now' });
  expect(s.video.play).not.toHaveBeenCalled();
});

test('14.C14: while the server refuses the connection the catalog comes from its own route', async () => {
  const s = servers();
  s.devices.refuse = () => ({ status: 404, body: { error: 'devices_off' } });
  render(<App />);
  await settle();
  const own = () => s.sessions.asked.filter((r) => r.url === '/api/v1/events').length;
  expect(own()).toBeGreaterThan(0);
  s.devices.refuse = null;
  await pass(60_000);
  s.devices.last().hello({ ...HELLO, arrived: Date.now() });
  await settle();
  const before = own();
  const changed = vi.fn();
  window.addEventListener(CATALOG_UPDATED, changed);
  s.devices.last().event('catalog', {});
  await settle();
  await pass(1_500);
  expect(changed).toHaveBeenCalled();
  await pass(60_000);
  expect(own()).toBe(before);
  window.removeEventListener(CATALOG_UPDATED, changed);
});
