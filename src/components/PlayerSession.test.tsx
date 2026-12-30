// The player in its play session (spec/portal/people.md, A play session;
// spec/chino/errors.md, When an account's limits refuse), against a stand-in
// server and hls.js.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { FakeHls, mediaStandIns } from '../test/hls';
import { emptyStorage, playServer } from '../test/playServer';
import { pass } from '../test/server';
import { PlayerPage } from './PlayerPage';

vi.mock('react-oidc-context', () => import('../test/auth'));
vi.mock('hls.js', async () => ({ default: (await import('../test/hls')).FakeHls }));

beforeEach(() => {
  vi.useFakeTimers();
  FakeHls.instances = [];
  vi.stubGlobal('localStorage', emptyStorage());
  vi.stubGlobal('sessionStorage', emptyStorage());
  mediaStandIns();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The player of one title, once what it asked at first is answered. */
async function open() {
  const view = render(<PlayerPage itemId="title-1" />);
  await settle();
  return view;
}

/** What the answers on their way set in motion, without time passing. */
async function settle() {
  for (let i = 0; i < 6; i++) await pass();
}

const param = (url: string, name: string) => new URL(url, 'http://app.test').searchParams.get(name);

/** What hls.js would send for `url`, as the player changes it. */
function sent(url: string): string {
  let opened = url;
  FakeHls.last.config.xhrSetup?.({ open: (_: string, to: string) => void (opened = to) } as unknown as XMLHttpRequest, url);
  return opened;
}

test('the session is opened before anything asks for a stream, and every address carries its pass', async () => {
  const server = playServer();
  server.answer = (r) => (r.url.includes('/play/info') ? { body: { mode: 'packaged' } } : undefined);
  await open();
  const first = server.asked.findIndex((r) => r.url === '/api/v1/play/sessions');
  expect(first).toBeGreaterThanOrEqual(0);
  expect(server.asked.slice(0, first).filter((r) => r.url.includes('/play/'))).toEqual([]);
  expect(server.asked[first].body).toMatchObject({ kind: 'play', itemId: 'title-1', extraId: null, client: 'chino-web' });
  expect(server.asked[first].body?.device).toMatchObject({ id: expect.stringMatching(/^[0-9a-f]{32}$/), kind: 'computer' });
  expect(param(FakeHls.last.source, 'stream')).toBe('pass1');
  const streamed = server.streamed();
  expect(streamed.some((u) => u.includes('/play/info?'))).toBe(true);
  expect(streamed.some((u) => u.includes('/play/trickplay/thumbnails.vtt?'))).toBe(true);
  expect(streamed.map((u) => param(u, 'stream'))).toEqual(streamed.map(() => 'pass1'));
});

test('a server from before the sessions plays with the stream token, as it did', async () => {
  const server = playServer();
  server.answer = (r) => (r.url.startsWith('/api/v1/play/sessions') ? { status: 404 } : undefined);
  await open();
  expect(param(FakeHls.last.source, 'stream')).toBe('stream-token');
  expect(sent('http://app.test/seg.m4s?stream=stream-token')).toBe('http://app.test/seg.m4s?stream=stream-token');
  await pass(120_000);
  expect(server.sessions()).toEqual(['POST /']);
});

test('a session that ran out is opened again without a word: the pass changes, the source stays', async () => {
  const server = playServer();
  let ran = true;
  server.answer = (r) => (r.url.endsWith('/beat') && ran ? ((ran = false), { status: 410, body: { error: 'session_ended', by: 'timeout' } }) : undefined);
  const view = await open();
  const hls = FakeHls.last;
  // It plays: the startup deadline is met.
  fireEvent.loadedData(view.container.querySelector('video') as HTMLVideoElement);
  expect(sent('http://app.test/seg.m4s?stream=pass1')).toBe('http://app.test/seg.m4s?stream=pass1');
  await pass(30_000);
  expect(server.sessions()).toEqual(['POST /', 'POST /s1/beat', 'POST /']);
  expect(FakeHls.instances).toEqual([hls]);
  expect(hls.destroyed).toBe(false);
  expect(sent('http://app.test/seg.m4s?caps=hvc&stream=pass1')).toBe('http://app.test/seg.m4s?caps=hvc&stream=pass2');
});

test('a request refused because the session ran out: another session, and the source built again with it', async () => {
  const server = playServer();
  let ran = true;
  server.answer = (r) => (r.url.endsWith('/beat') && ran ? ((ran = false), { status: 410, body: { error: 'session_ended', by: 'timeout' } }) : undefined);
  await open();
  const first = FakeHls.last;
  await act(async () => first.refuse(410, { error: 'session_ended', by: 'timeout' }));
  await settle();
  expect(first.destroyed).toBe(true);
  expect(FakeHls.instances.length).toBe(2);
  expect(param(FakeHls.last.source, 'stream')).toBe('pass2');
  expect(screen.queryByText('this stream was stopped')).toBeNull();
});

test('stopped by an admin: the screen says who, the player is gone, and nothing more is asked', async () => {
  const server = playServer();
  server.answer = (r) => (r.url.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by: 'admin', name: 'Alex Urban' } } : undefined);
  const view = await open();
  const hls = FakeHls.last;
  await act(async () => hls.refuse(410, { error: 'session_ended', by: 'admin', name: 'Alex Urban' }));
  await pass();
  expect(screen.getByRole('heading').textContent).toBe('this stream was stopped');
  expect(screen.getByText('Alex Urban, an admin of this server, stopped it.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'back' })).toBeTruthy();
  // The empty state's error drawing, above the heading.
  const drawing = view.container.querySelector('svg.w-40')!;
  expect(drawing?.innerHTML).toContain('#F85149');
  expect(drawing.compareDocumentPosition(screen.getByRole('heading')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(view.container.querySelector('video')).toBeNull();
  expect(hls.destroyed).toBe(true);
  const asked = server.asked.length;
  await pass(120_000);
  expect(server.asked.length).toBe(asked);
});

test('a session the server could not check is asked again after its Retry-After: no failure, no lower quality', async () => {
  const server = playServer();
  await open();
  const hls = FakeHls.last;
  await act(async () => hls.refuse(503, { error: 'session_unchecked' }, { fatal: false }));
  await act(async () => hls.refuse(503, { error: 'session_unchecked' }));
  expect(hls.starts).toBe(0);
  await pass(999);
  expect(hls.starts).toBe(0);
  await pass(1);
  expect(hls.starts).toBe(1);
  await act(async () => hls.refuse(503, { error: 'session_unchecked' }, { details: 'manifestLoadError' }));
  await pass(1_000);
  expect(hls.loads).toBe(2);
  expect(hls.destroyed).toBe(false);
  expect(FakeHls.instances).toEqual([hls]);
  expect(server.sessions()).toEqual(['POST /']);
});

test('the account plays elsewhere: the dialog lists where, nothing plays until one is stopped', async () => {
  const server = playServer();
  let full = true;
  server.answer = (r) => {
    if (r.method === 'DELETE') {
      full = false;
      return undefined;
    }
    if (!full || r.url !== '/api/v1/play/sessions') return undefined;
    const sessions = [{ id: 'tv', device: { name: 'Living room', kind: 'tv' }, title: 'A title', state: 'paused', startedAt: new Date(2026, 11, 22, 18, 42).toISOString() }];
    return { status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions } };
  };
  await open();
  expect(screen.getByRole('dialog').textContent).toContain('playing elsewhere');
  expect(screen.getByText('This account plays on 1 device at a time, and it is playing.')).toBeTruthy();
  expect(screen.getByText('Living room')).toBeTruthy();
  expect(screen.getByText('A title')).toBeTruthy();
  expect(screen.getByText('paused since 18:42')).toBeTruthy();
  expect(document.activeElement?.textContent).toBe('cancel');
  expect(FakeHls.instances).toEqual([]);
  expect(server.streamed()).toEqual([]);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'stop' })));
  await settle();
  expect(server.sessions()).toEqual(['POST /', 'DELETE /tv', 'POST /']);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(param(FakeHls.last.source, 'stream')).toBe('pass1');
});

test('a title that is not there says so', async () => {
  const server = playServer();
  server.answer = (r) => (r.url === '/api/v1/play/sessions' ? { status: 404, body: { error: 'title_not_found' } } : undefined);
  await open();
  expect(screen.getByRole('heading').textContent).toBe("this title isn't in the library anymore");
  expect(FakeHls.instances).toEqual([]);
});

test('leaving the page ends the session with a request that outlives it, as unmounting does', async () => {
  const server = playServer();
  const view = await open();
  await act(async () => void window.dispatchEvent(new Event('pagehide')));
  expect(server.sessions()).toEqual(['POST /', 'DELETE /s1']);
  expect(server.asked.find((r) => r.method === 'DELETE')?.keepalive).toBe(true);
  // Unmounted after that: not ended twice.
  view.unmount();
  expect(server.sessions()).toEqual(['POST /', 'DELETE /s1']);
});

const gone = { error: 'session_ended', by: 'timeout' };
/** The beat's first answer says the session ran out. */
function ranOutOnce(server: ReturnType<typeof playServer>) {
  let ran = true;
  server.answer = (r) => (r.url.endsWith('/beat') && ran ? ((ran = false), { status: 410, body: gone }) : undefined);
}
const videoOf = (view: { container: HTMLElement }) => view.container.querySelector('video') as HTMLVideoElement;

/** The tab goes into the background for `ms`, and is seen again. */
async function away(ms: number) {
  const seen = vi.spyOn(Document.prototype, 'visibilityState', 'get').mockReturnValue('hidden');
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  await pass(ms);
  seen.mockReturnValue('visible');
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
}

test('a stream token refused while the session is lost is minted again, and the source built with it', async () => {
  const server = playServer();
  let beats = 0;
  let openings = 0;
  server.answer = (r) => {
    if (r.url.endsWith('/beat') && beats++ === 0) return { status: 410, body: gone };
    return r.url === '/api/v1/play/sessions' && ++openings === 2 ? { status: 502 } : undefined;
  };
  const view = await open();
  fireEvent.loadedData(videoOf(view));
  const hls = FakeHls.last;
  await pass(30_000);
  await settle();
  await act(async () => hls.refuse(401, {}));
  await settle();
  expect(hls.destroyed).toBe(true);
  expect(FakeHls.instances.length).toBe(2);
});

test('a resumed tab builds its source again after a few seconds at most, beat answered or not', async () => {
  const server = playServer();
  server.answer = (r) => (r.url.endsWith('/beat') ? { never: true } : undefined);
  const view = await open();
  fireEvent.loadedData(videoOf(view));
  await away(20_000);
  await pass(3_000);
  await settle();
  expect(FakeHls.instances.length).toBe(2);
});

test('a lost session and an opening that fails: playing goes on with the stream token, then with the next pass, the source kept', async () => {
  const server = playServer();
  let beats = 0;
  let openings = 0;
  server.answer = (r) => {
    if (r.url.endsWith('/beat') && beats++ === 0) return { status: 410, body: gone };
    return r.url === '/api/v1/play/sessions' && ++openings === 2 ? { status: 502 } : undefined;
  };
  const view = await open();
  fireEvent.loadedData(videoOf(view));
  const hls = FakeHls.last;
  await pass(30_000);
  await settle();
  expect(sent('http://app.test/seg.m4s?stream=pass1')).toBe('http://app.test/seg.m4s?stream=stream-token');
  await pass(5_000);
  await settle();
  expect(sent('http://app.test/seg.m4s?stream=pass1')).toBe('http://app.test/seg.m4s?stream=pass2');
  expect(FakeHls.instances).toEqual([hls]);
  expect(hls.destroyed).toBe(false);
});

test('left while the session was opening and shown again from the back/forward cache: the player comes', async () => {
  const server = playServer();
  let first = true;
  server.answer = (r) => (r.url === '/api/v1/play/sessions' && first ? ((first = false), { never: true }) : undefined);
  const view = render(<PlayerPage itemId="title-1" />);
  await pass(100);
  await act(async () => void window.dispatchEvent(new Event('pagehide')));
  await pass(5_000);
  const back = Object.defineProperty(new Event('pageshow'), 'persisted', { value: true });
  await act(async () => void window.dispatchEvent(back));
  await settle();
  expect(view.container.querySelector('video')).not.toBeNull();
  expect(param(FakeHls.last.source, 'stream')).toBe('pass1');
});

test('media refused while the beat says the session is alive: built again once, then not for 5 s', async () => {
  const server = playServer();
  const view = await open();
  fireEvent.loadedData(videoOf(view));
  await act(async () => FakeHls.last.refuse(410, gone, { details: 'manifestLoadError' }));
  await settle();
  expect(FakeHls.instances.length).toBe(2);
  await act(async () => FakeHls.last.refuse(410, gone, { details: 'manifestLoadError' }));
  await settle();
  expect(FakeHls.instances.length).toBe(2);
  await pass(4_999);
  expect(FakeHls.instances.length).toBe(2);
  await pass(1);
  await settle();
  expect(FakeHls.instances.length).toBe(3);
});

test('a paused player whose session ran out while another tab plays keeps its source on return, until it plays', async () => {
  const server = playServer();
  ranOutOnce(server);
  const view = await open();
  fireEvent.loadedData(videoOf(view));
  localStorage.setItem('chino:playingTab', 'another');
  await pass(30_000);
  await away(20_000);
  await pass(5_000);
  await settle();
  expect(FakeHls.instances.length).toBe(1);
  expect(FakeHls.last.destroyed).toBe(false);
  await act(async () => void fireEvent.play(videoOf(view)));
  await settle();
  expect(FakeHls.instances.length).toBe(2);
  expect(param(FakeHls.last.source, 'stream')).toBe('pass2');
});

test('the same where the return is what finds the session ran out', async () => {
  const server = playServer();
  ranOutOnce(server);
  const view = await open();
  fireEvent.loadedData(videoOf(view));
  localStorage.setItem('chino:playingTab', 'another');
  await away(20_000);
  await pass(5_000);
  await settle();
  expect(FakeHls.instances.length).toBe(1);
});

test('a paused player refused while it rests holds its picture, and is built again when it plays', async () => {
  const server = playServer();
  ranOutOnce(server);
  const view = await open();
  const video = videoOf(view);
  fireEvent.loadedData(video);
  Object.defineProperties(video, { readyState: { value: 4 }, videoWidth: { value: 1920 }, videoHeight: { value: 800 } });
  localStorage.setItem('chino:playingTab', 'another');
  await pass(30_000);
  await act(async () => FakeHls.last.refuse(410, gone));
  await pass(60_000);
  expect(FakeHls.instances.length).toBe(1);
  expect(view.container.querySelector('canvas.object-contain')?.classList.contains('hidden')).toBe(false);
  await act(async () => void fireEvent.play(video));
  await settle();
  expect(FakeHls.instances.length).toBe(2);
});

test('each stop of the dialog names its row, and the focus goes to cancel when the pressed row is gone', async () => {
  const server = playServer();
  const rows = [
    { id: 'tv', device: { name: 'Living room' }, title: 'One film' },
    { id: 'tablet', device: { name: 'Kitchen' }, title: 'Another' },
  ];
  let playing = rows;
  server.answer = (r) => {
    if (r.method === 'DELETE') {
      playing = rows.slice(1);
      return undefined;
    }
    return r.url === '/api/v1/play/sessions' ? { status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions: playing } } : undefined;
  };
  await open();
  const described = (button: HTMLElement) =>
    (button.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
  const stops = screen.getAllByRole('button', { name: 'stop' });
  expect(stops.map(described)).toEqual(['Living room One film', 'Kitchen Another']);
  stops[0].focus();
  await act(async () => fireEvent.click(stops[0]));
  await settle();
  expect(screen.getAllByRole('button', { name: 'stop' }).length).toBe(1);
  expect(document.activeElement?.textContent).toBe('cancel');
});

test('no line of the console and no report carries the pass or the installation id', async () => {
  const server = playServer();
  const view = await open();
  fireEvent.loadedData(videoOf(view));
  await act(async () => FakeHls.last.refuse(502, {}, { fragment: 'http://app.test/seg.m4s?stream=pass1' }));
  await pass(20_000);
  await act(async () => void window.dispatchEvent(new Event('pagehide')));
  const lines = [console.log, console.warn, console.error].flatMap((f) => vi.mocked(f).mock.calls.map((c) => JSON.stringify(c)));
  const reports = server.asked.filter((r) => r.url.startsWith('/api/v1/play/events')).map((r) => JSON.stringify(r.body));
  expect(reports.join()).toContain('hls_fatal');
  const id = localStorage.getItem('chino:installationId') as string;
  expect([...lines, ...reports].filter((s) => s.includes('pass1') || s.includes(id))).toEqual([]);
});

for (const [name, route] of [
  ['the info', '/play/info?'],
  ['the scrub previews', '/play/trickplay/thumbnails.vtt?'],
]) {
  test(`${name} refused because the session ran out: the beat is asked at once`, async () => {
    const server = playServer();
    let refused = false;
    server.answer = (r) => (r.url.includes(route) && !refused ? ((refused = true), { status: 410, body: gone }) : undefined);
    await open();
    await settle();
    expect(refused).toBe(true);
    expect(server.sessions()).toContain('POST /s1/beat');
  });
}

/** The video as a source that loaded has it: playing, at `at`. */
function playingAt(view: { container: HTMLElement }, at: number) {
  const video = videoOf(view);
  Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: at });
  Object.defineProperty(video, 'paused', { configurable: true, value: false });
  fireEvent.loadedData(video);
  return video;
}
/** A new source loads: the element starts over, and says its metadata. */
async function loads(video: HTMLVideoElement) {
  video.currentTime = 0;
  await act(async () => void fireEvent.loadedMetadata(video));
}
const startOf = () => (FakeHls.last.config as { startPosition?: number }).startPosition;

test('a session that opens late, after try again, keeps the place, and no progress of 0 is written', async () => {
  const server = playServer();
  let openings = 0;
  let late = () => {};
  server.answer = (r) => {
    if (r.url !== '/api/v1/play/sessions') return undefined;
    return ++openings === 1 ? { status: 502 } : { until: new Promise<void>((done) => (late = done)) };
  };
  const view = await open();
  const video = playingAt(view, 300);
  for (let i = 0; i < 4; i++) await act(async () => FakeHls.last.refuse(500, {}));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /again/i })));
  await settle();
  expect(startOf()).toBe(300);
  await loads(video);
  expect(video.currentTime).toBe(300);
  await act(async () => late());
  await settle();
  expect(param(FakeHls.last.source, 'stream')).toBe('pass1');
  expect(startOf()).toBe(300);
  await loads(video);
  expect(video.currentTime).toBe(300);
  await pass(10_000);
  const written = server.asked.filter((r) => r.method === 'POST' && r.url.endsWith('/progress')).map((r) => r.body?.position_sec);
  expect(written).toEqual([300]);
});

test('a first opening with no answer from a server that keeps sessions is tried again, and the film keeps its place', async () => {
  localStorage.setItem('chino:playSessions', '1');
  const server = playServer();
  let first = true;
  server.answer = (r) => (r.url === '/api/v1/play/sessions' && first ? ((first = false), { status: 502 }) : undefined);
  const view = await open();
  expect(param(FakeHls.last.source, 'stream')).toBe('stream-token');
  playingAt(view, 120);
  await pass(5_000);
  await settle();
  expect(param(FakeHls.last.source, 'stream')).toBe('pass1');
  expect(startOf()).toBe(120);
});

test('from a server not known to keep sessions, a first opening with no answer is not tried again', async () => {
  const server = playServer();
  let first = true;
  server.answer = (r) => (r.url === '/api/v1/play/sessions' && first ? ((first = false), { status: 502 }) : undefined);
  const view = await open();
  playingAt(view, 10);
  await pass(600_000);
  expect(server.sessions()).toEqual(['POST /']);
});

test('a film that plays on after a lost session is not stopped by the limit: no dialog, and the tries go on', async () => {
  const server = playServer();
  let beats = 0;
  let openings = 0;
  server.answer = (r) => {
    if (r.url.endsWith('/beat') && beats++ === 0) return { status: 410, body: gone };
    if (r.url !== '/api/v1/play/sessions' || ++openings === 1) return undefined;
    return openings === 2 ? { status: 502 } : { status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions: [] } };
  };
  const view = await open();
  playingAt(view, 300);
  const hls = FakeHls.last;
  await pass(30_000);
  await settle();
  await pass(5_000);
  await settle();
  expect(openings).toBe(3);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(view.container.querySelector('video')).not.toBeNull();
  expect(FakeHls.instances).toEqual([hls]);
  expect(hls.destroyed).toBe(false);
  expect(sent('http://app.test/seg.m4s?stream=pass1')).toBe('http://app.test/seg.m4s?stream=stream-token');
  await pass(10_000);
  await settle();
  expect(openings).toBe(4);
});

test('a source built again for a new session does not unmute a film the viewer muted', async () => {
  const server = playServer();
  ranOutOnce(server);
  const view = await open();
  const video = playingAt(view, 50);
  video.muted = true;
  fireEvent.volumeChange(video);
  await act(async () => FakeHls.last.refuse(410, gone));
  await settle();
  expect(FakeHls.instances.length).toBe(2);
  await loads(video);
  expect(video.muted).toBe(true);
});

test('a subtitle track loaded again with the next pass takes the offset once, and a nudge counts from the file', async () => {
  // jsdom has no text tracks: one for each <track>, its cues there once it loaded.
  type Cue = { startTime: number; endTime: number; text: string };
  const tracks = new WeakMap<Element, EventTarget & { mode: string; cues: Cue[]; activeCues: Cue[] }>();
  Object.defineProperty(window.HTMLTrackElement.prototype, 'track', {
    configurable: true,
    get(this: Element) {
      const own = tracks.get(this) ?? Object.assign(new EventTarget(), { mode: 'disabled', cues: [] as Cue[], activeCues: [] as Cue[] });
      tracks.set(this, own);
      return own;
    },
  });
  onTestFinished(() => void delete (window.HTMLTrackElement.prototype as { track?: unknown }).track);
  const server = playServer();
  let ran = false;
  server.answer = (r) => {
    if (r.url.endsWith('/beat') && !ran) return (ran = true), { status: 410, body: gone };
    // German audio: the English sidecar comes on by itself.
    if (r.url.startsWith('/api/v1/items/title-1/play/info')) return { body: { audio_tracks: [{ index: 0, language: 'ger', default: true }] } };
    if (r.url === '/api/v1/items/title-1/subtitles') {
      return { body: { subtitles: [{ id: 'sc1', lang: 'eng', label: 'English', url: '/api/v1/items/title-1/subtitles/sc1', format: 'srt' }] } };
    }
    return undefined;
  };
  const view = await open();
  const element = () => view.container.querySelector('track')!;
  const cues = () => (element() as HTMLTrackElement).track.cues as unknown as Cue[];
  const load = async () => {
    cues().push({ startTime: 10, endTime: 12, text: 'a line' });
    await act(async () => void element().dispatchEvent(new Event('load')));
  };
  playingAt(view, 5);
  await load();
  const first = element();
  await act(async () => fireEvent.click(screen.getByTitle('Subtitles')));
  const later = () => act(async () => fireEvent.click(screen.getByTitle('Later (+0.25s)')));
  await later();
  await later();
  expect(cues()[0].startTime).toBe(10.5);
  await pass(30_000);
  await settle();
  expect(element()).not.toBe(first);
  await load();
  expect(cues()[0]).toMatchObject({ startTime: 10.5, endTime: 12.5 });
  await later();
  expect(cues()[0]).toMatchObject({ startTime: 10.75, endTime: 12.75 });
});

test('leaving while a source is down and a session lost leaves nothing that asks', async () => {
  const server = playServer();
  server.answer = (r) => (r.url.endsWith('/beat') ? { status: 500 } : undefined);
  const view = await open();
  playingAt(view, 300);
  await act(async () => FakeHls.last.refuse(410, gone));
  await pass(12_000);
  view.unmount();
  const asked = server.asked.length;
  const built = FakeHls.instances.length;
  await pass(600_000);
  expect(server.asked.length).toBe(asked);
  expect(FakeHls.instances.length).toBe(built);
});

for (const [name, failsFirst] of [
  ['tried again after an opening that failed', true],
  ['made at once after the session ran out', false],
] as const) {
  test(`a film that plays on is not taken down by "not found" to the opening ${name}`, async () => {
    const server = playServer();
    let openings = 0;
    server.answer = (r) => {
      if (r.url.endsWith('/beat')) return { status: 410, body: gone };
      if (r.url !== '/api/v1/play/sessions' || ++openings === 1) return undefined;
      return failsFirst && openings === 2 ? { status: 502 } : { status: 404, body: { error: 'title_not_found' } };
    };
    const view = await open();
    playingAt(view, 300);
    const hls = FakeHls.last;
    await pass(30_000);
    await settle();
    await pass(5_000);
    await settle();
    expect(openings).toBeGreaterThan(failsFirst ? 2 : 1);
    expect(screen.queryByText(/in the library/i)).toBeNull();
    expect(view.container.querySelector('video')).not.toBeNull();
    expect(hls.destroyed).toBe(false);
  });
}

/** A media key or the picture-in-picture window: only the element says so,
 *  with `ahead` seconds of the stream still buffered. A stall has none. */
async function pausedByElement(video: HTMLVideoElement, ahead = 30) {
  Object.defineProperty(video, 'paused', { configurable: true, value: true });
  Object.defineProperty(video, 'buffered', {
    configurable: true,
    get: () => ({ length: 1, start: () => 0, end: () => video.currentTime + ahead }),
  });
  await act(async () => void fireEvent.pause(video));
}
const plays = () => vi.mocked(window.HTMLMediaElement.prototype.play).mock.calls.length;
/** A server known to keep sessions, whose first opening fails. */
function failsOnce() {
  localStorage.setItem('chino:playSessions', '1');
  const server = playServer();
  let first = true;
  server.answer = (r) => (r.url === '/api/v1/play/sessions' && first ? ((first = false), { status: 502 }) : undefined);
  return server;
}

test('a film paused by a media key stays paused when the session opens late, until it is played', async () => {
  failsOnce();
  const view = await open();
  const video = playingAt(view, 300);
  await pausedByElement(video);
  const before = plays();
  await pass(5_000);
  await settle();
  expect(param(FakeHls.last.source, 'stream')).toBe('pass1');
  await loads(video);
  expect(plays()).toBe(before);
  // The same key plays it: the next source plays by itself again.
  await act(async () => void fireEvent.play(video));
  await loads(video);
  expect(plays()).toBeGreaterThan(before);
});

test('a film paused by a media key stays paused over the source built as the tab returns', async () => {
  playServer();
  const view = await open();
  const video = playingAt(view, 300);
  await pausedByElement(video);
  await pass(5_000);
  const before = plays();
  await away(20_000);
  await settle();
  expect(FakeHls.instances.length).toBe(2);
  await loads(video);
  expect(plays()).toBe(before);
});

test('a film paused by a media key stays paused when its source is refused and built again', async () => {
  const server = playServer();
  ranOutOnce(server);
  const view = await open();
  const video = playingAt(view, 300);
  await pausedByElement(video);
  const before = plays();
  await act(async () => FakeHls.last.refuse(410, gone));
  await settle();
  expect(FakeHls.instances.length).toBe(2);
  await loads(video);
  expect(plays()).toBe(before);
});

test('a film paused by a media key stays paused when its source goes before the element has told of it', async () => {
  const server = playServer();
  ranOutOnce(server);
  const view = await open();
  const video = playingAt(view, 300);
  Object.defineProperty(video, 'paused', { configurable: true, value: true });
  Object.defineProperty(video, 'buffered', { configurable: true, value: { length: 1, start: () => 0, end: () => 330 } });
  const before = plays();
  await act(async () => FakeHls.last.refuse(410, gone));
  await settle();
  await loads(video);
  expect(plays()).toBe(before);
});

test('a playing film whose source is taken down is not taken for paused', async () => {
  const server = playServer();
  ranOutOnce(server);
  const view = await open();
  const video = playingAt(view, 300);
  // A browser pauses the element as its source goes.
  const hls = FakeHls.last;
  const destroy = hls.destroy.bind(hls);
  hls.destroy = () => {
    Object.defineProperty(video, 'paused', { configurable: true, value: true });
    destroy();
  };
  const before = plays();
  await act(async () => hls.refuse(410, gone));
  await away(20_000);
  await settle();
  await loads(video);
  expect(plays()).toBeGreaterThan(before);
});

/** The page goes into the background, or is seen again. */
async function page(state: 'hidden' | 'visible') {
  vi.spyOn(Document.prototype, 'visibilityState', 'get').mockReturnValue(state);
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
}
/** Back after `ms` in the background: the source is built anew. Returns how
 *  often it asked to play. */
async function backAfter(ms: number, video: HTMLVideoElement) {
  await pass(ms);
  const before = plays();
  await page('visible');
  await settle();
  expect(FakeHls.instances.length).toBe(2);
  await loads(video);
  return plays() - before;
}

for (const [order, leave] of [
  ['as the page goes', async (video: HTMLVideoElement) => (await page('hidden'), await pass(300), await pausedByElement(video))],
  ['just before the page says it went', async (video: HTMLVideoElement) => (await pausedByElement(video), await pass(300), await page('hidden'))],
] as const) {
  test(`a film the browser paused ${order} plays on when the tab returns`, async () => {
    playServer();
    const view = await open();
    const video = playingAt(view, 300);
    await leave(video);
    expect(await backAfter(20_000, video)).toBeGreaterThan(0);
  });
}

test('a pause in a hidden page, long after it went, is the viewer\'s and stays', async () => {
  playServer();
  const view = await open();
  const video = playingAt(view, 300);
  await page('hidden');
  await pass(5_000);
  await pausedByElement(video);
  expect(await backAfter(20_000, video)).toBe(0);
});

for (const [name, enter] of [
  ['the picture-in-picture window', (video: HTMLVideoElement) => Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, value: video })],
  ['Safari\'s picture-in-picture', (video: HTMLVideoElement) => Object.defineProperty(video, 'webkitPresentationMode', { configurable: true, value: 'picture-in-picture' })],
] as const) {
  test(`a pause in ${name} is the viewer's, also as the page goes`, async () => {
    onTestFinished(() => void delete (document as { pictureInPictureElement?: unknown }).pictureInPictureElement);
    playServer();
    const view = await open();
    const video = playingAt(view, 300);
    enter(video);
    await page('hidden');
    await pass(300);
    await pausedByElement(video);
    expect(await backAfter(20_000, video)).toBe(0);
  });
}

test('try again on a player resting while another tab held the device opens a session, and plays', async () => {
  const server = playServer();
  ranOutOnce(server);
  const view = await open();
  localStorage.setItem('chino:playingTab', 'another');
  // The network fails for good, and the session runs out meanwhile.
  for (let i = 0; i < 4; i++) await act(async () => FakeHls.last.refuse(500, {}));
  await pass(30_000);
  await settle();
  expect(server.sessions().filter((s) => s === 'POST /').length).toBe(1);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /again/i })));
  await settle();
  expect(server.sessions().filter((s) => s === 'POST /').length).toBe(2);
  expect(param(sent(FakeHls.last.source), 'stream')).toBe('pass2');
  expect(view.container.querySelector('video')).not.toBeNull();
});

test('a pass refused again and again opens one session more, then the player says it failed', async () => {
  const server = playServer();
  await open();
  for (let i = 0; i < 12; i++) {
    await act(async () => FakeHls.last.refuse(401, {}));
    await pass(2_000);
    await settle();
  }
  expect(server.sessions().filter((s) => s === 'POST /').length).toBe(2);
  expect(screen.getByRole('button', { name: /again/i })).toBeTruthy();
});

test('a film the browser paused, back soon and left paused, is not started by a later tab switch', async () => {
  playServer();
  const view = await open();
  const video = playingAt(view, 300);
  await page('hidden');
  await pass(300);
  await pausedByElement(video);
  await pass(5_000);
  await page('visible');
  await pass(600_000);
  await page('hidden');
  expect(await backAfter(20_000, video)).toBe(0);
});

/** The first opening overtaken by a newer one of this device, another tab of
 *  this browser having opened last. */
function overtakenByAnotherTab() {
  const server = playServer();
  let first = true;
  server.answer = (r) => {
    if (r.url !== '/api/v1/play/sessions' || !first) return undefined;
    first = false;
    localStorage.setItem('chino:playingTab', 'another');
    return { status: 410, body: { error: 'session_ended', by: 'self' } };
  };
  return server;
}
const openingsOf = (server: ReturnType<typeof playServer>) => server.sessions().filter((s) => s === 'POST /').length;
/** The element starts playing: by itself, or at a media key. */
async function starts(video: HTMLVideoElement) {
  Object.defineProperty(video, 'paused', { configurable: true, value: false });
  await act(async () => void fireEvent.play(video));
  await settle();
}

test('overtaken by another tab: no screen, and autoplay opens nothing; play after a pause does', async () => {
  const server = overtakenByAnotherTab();
  const view = await open();
  const video = playingAt(view, 300);
  expect(screen.queryByText(/stopped/i)).toBeNull();
  await starts(video);
  await pass(600_000);
  expect(openingsOf(server)).toBe(1);
  await pausedByElement(video);
  await starts(video);
  expect(openingsOf(server)).toBe(2);
});

test('overtaken by another tab: the space key that plays opens one', async () => {
  const server = overtakenByAnotherTab();
  const view = await open();
  const video = playingAt(view, 300);
  Object.defineProperty(video, 'paused', { configurable: true, value: true });
  await act(async () => void fireEvent.keyDown(window, { key: ' ' }));
  await settle();
  expect(openingsOf(server)).toBe(2);
});

test('overtaken by another tab: "try again" opens one', async () => {
  const server = overtakenByAnotherTab();
  await open();
  for (let i = 0; i < 4; i++) await act(async () => FakeHls.last.refuse(500, {}));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /again/i })));
  await settle();
  expect(openingsOf(server)).toBe(2);
});

test('overtaken by another tab: the player playing on after a stall is no act', async () => {
  const server = overtakenByAnotherTab();
  const view = await open();
  const video = playingAt(view, 300);
  await pausedByElement(video, 0);
  await act(async () => void fireEvent.canPlay(video));
  await starts(video);
  expect(openingsOf(server)).toBe(1);
});

test('overtaken by another tab: a source built again as the tab returns plays by itself, which is no act', async () => {
  const server = overtakenByAnotherTab();
  const view = await open();
  const video = playingAt(view, 300);
  // The browser pauses it in the background; the source built on return plays.
  await page('hidden');
  await pass(300);
  await pausedByElement(video);
  await backAfter(20_000, video);
  await starts(video);
  expect(openingsOf(server)).toBe(1);
});

test('unmounting ends the session, as going to another page of the app does', async () => {
  const server = playServer();
  const view = await open();
  view.unmount();
  expect(server.sessions()).toEqual(['POST /', 'DELETE /s1']);
});
