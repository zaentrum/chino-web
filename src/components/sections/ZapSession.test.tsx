// A visit to Zap in its one play session (spec/portal/people.md, A play
// session), against a stand-in server and hls.js.
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useZapAppStartWarm } from '../../hooks/useZapPrefetch';
import type { KatalogItem } from '../../hooks/useItems';
import { FakeHls, mediaStandIns, show } from '../../test/hls';
import { emptyStorage, playServer, type Reply, type Request } from '../../test/playServer';
import { pass } from '../../test/server';
import { ZapSection } from './ZapSection';

vi.mock('react-oidc-context', () => import('../../test/auth'));
vi.mock('hls.js', async () => ({ default: (await import('../../test/hls')).FakeHls }));

beforeEach(() => {
  vi.useFakeTimers();
  FakeHls.instances = [];
  vi.stubGlobal('localStorage', emptyStorage());
  vi.stubGlobal('sessionStorage', emptyStorage());
  mediaStandIns();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A feed of two clips; `n` keeps their ids apart between tests, as the
 *  prefetch remembers what it warmed. */
const clips = (n: number) =>
  ['a', 'b'].map((c) => ({ id: `clip-${n}${c}`, type: 'movie', title: `Clip ${c}`, duration_ms: 600_000, seek_sec: 100, mid_source: 'percent' }));

function zapServer(n: number, answer?: (r: Request) => Reply | undefined) {
  const server = playServer();
  server.answer = (r) => answer?.(r) ?? (r.url.startsWith('/api/v1/play/zap-feed') ? { body: { items: clips(n) } } : undefined);
  return server;
}

async function visit() {
  const view = render(<ZapSection />);
  for (let i = 0; i < 4; i++) await pass();
  return view;
}

const param = (url: string, name: string) => new URL(url, 'http://app.test').searchParams.get(name);
const card = (view: ReturnType<typeof render>, id: string) => view.container.querySelector(`[data-zap-id="${id}"]`)!;

test('one session for the visit: opened with the first clip, told of the one on show by the next beat', async () => {
  const server = zapServer(1);
  const view = await visit();
  expect(server.sessions()).toEqual(['POST /']);
  expect(server.asked.find((r) => r.url === '/api/v1/play/sessions')?.body).toMatchObject({ kind: 'zap', itemId: 'clip-1a' });
  expect(param(FakeHls.last.source, 'stream')).toBe('pass1');
  // The clips that are only prepared, and the warm of the next one, take the
  // visit's pass and no place of their own.
  await pass(600);
  const streamed = server.streamed();
  expect(streamed.some((u) => u.includes('/items/clip-1b/play/master.m3u8?'))).toBe(true);
  expect(streamed.some((u) => u.includes('/items/clip-1b/play/prewarm?'))).toBe(true);
  expect(streamed.map((u) => param(u, 'stream'))).toEqual(streamed.map(() => 'pass1'));
  await act(async () => show(card(view, 'clip-1b')));
  await pass(30_000);
  const beat = server.asked.find((r) => r.url === '/api/v1/play/sessions/s1/beat');
  expect(beat?.body).toMatchObject({ itemId: 'clip-1b', state: 'paused' });
  expect(server.sessions()).toEqual(['POST /', 'POST /s1/beat']);
  view.unmount();
  expect(server.sessions().at(-1)).toBe('DELETE /s1');
});

test('a server from before the sessions: the clips play with the stream token, and the warm carries none', async () => {
  const server = zapServer(2, (r) => (r.url === '/api/v1/play/sessions' ? { status: 404 } : undefined));
  await visit();
  await pass(600);
  expect(param(FakeHls.last.source, 'stream')).toBe('stream-token');
  const prewarm = server.asked.find((r) => r.url.includes('/play/prewarm'));
  expect(prewarm).toBeTruthy();
  expect(param(prewarm!.url, 'stream')).toBeNull();
});

test('the account plays elsewhere: the dialog, and no clip is asked for', async () => {
  const sessions = [{ id: 'tv', device: { name: 'Living room' }, title: 'A title', state: 'playing' }];
  const server = zapServer(3, (r) =>
    r.url === '/api/v1/play/sessions' ? { status: 409, body: { error: 'too_many_streams', maxStreams: 2, sessions } } : undefined,
  );
  await visit();
  await pass(600);
  expect(screen.getByText('This account plays on 2 devices at once, and both are playing.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'stop' })).toBeTruthy();
  expect(FakeHls.instances).toEqual([]);
  expect(server.streamed()).toEqual([]);
  expect(server.asked.some((r) => r.url.includes('/play/prewarm'))).toBe(false);
});

test('a clip refused because the session ran out: another session, and the clip built again where it was', async () => {
  let ran = true;
  zapServer(4, (r) => (r.url.endsWith('/beat') && ran ? ((ran = false), { status: 410, body: { error: 'session_ended', by: 'timeout' } }) : undefined));
  const view = await visit();
  const first = FakeHls.last;
  view.container.querySelector('video')!.currentTime = 123;
  await act(async () => first.refuse(410, { error: 'session_ended', by: 'timeout' }));
  for (let i = 0; i < 3; i++) await pass();
  expect(first.destroyed).toBe(true);
  expect(param(FakeHls.last.source, 'stream')).toBe('pass2');
  expect((FakeHls.last.config as { startPosition?: number }).startPosition).toBe(123);
});

const gone = { error: 'session_ended', by: 'timeout' };

test('a clip refused while the beat gets no good answer is asked for again once it does', async () => {
  let down = true;
  zapServer(6, (r) => (r.url.endsWith('/beat') && down ? { status: 500 } : undefined));
  await visit();
  const first = FakeHls.last;
  await act(async () => first.refuse(410, gone));
  for (let i = 0; i < 3; i++) await pass();
  expect(FakeHls.last).toBe(first);
  down = false;
  await pass(5_000);
  for (let i = 0; i < 3; i++) await pass();
  expect(FakeHls.last).not.toBe(first);
});

test('a clip refused while the beat says the session is alive: built again once, then not for 5 s', async () => {
  zapServer(7);
  await visit();
  const built = () => FakeHls.instances.length;
  const at = built();
  await act(async () => FakeHls.last.refuse(410, gone));
  for (let i = 0; i < 3; i++) await pass();
  expect(built()).toBe(at + 1);
  await act(async () => FakeHls.last.refuse(410, gone));
  for (let i = 0; i < 3; i++) await pass();
  expect(built()).toBe(at + 1);
  await pass(4_999);
  expect(built()).toBe(at + 1);
  await pass(1);
  expect(built()).toBe(at + 2);
});

const full = { status: 409, body: { error: 'too_many_streams', maxStreams: 1, sessions: [] } };

test('the clip that plays on after a lost session is not stopped by the limit: no dialog', async () => {
  let beats = 0;
  let openings = 0;
  zapServer(8, (r) => {
    if (r.url.endsWith('/beat') && beats++ === 0) return { status: 410, body: gone };
    return r.url === '/api/v1/play/sessions' && ++openings > 1 ? full : undefined;
  });
  await visit();
  const first = FakeHls.last;
  await pass(30_000);
  for (let i = 0; i < 4; i++) await pass();
  expect(openings).toBe(2);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(first.destroyed).toBe(false);
});

test('where Zap does show the dialog, the clip behind it is stopped', async () => {
  let openings = 0;
  zapServer(9, (r) => {
    if (r.url !== '/api/v1/play/sessions') return undefined;
    // The first clip's title is not there: it plays without a session, and the
    // next one is asked for, and refused.
    return ++openings === 1 ? { status: 404, body: { error: 'title_not_found' } } : full;
  });
  const view = await visit();
  expect(FakeHls.instances.some((h) => !h.destroyed)).toBe(true);
  await act(async () => show(card(view, 'clip-9b')));
  for (let i = 0; i < 4; i++) await pass();
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(FakeHls.instances.filter((h) => !h.destroyed)).toEqual([]);
});

test('a session that opens late keeps the clip\'s place', async () => {
  localStorage.setItem('chino:playSessions', '1');
  let first = true;
  zapServer(10, (r) => (r.url === '/api/v1/play/sessions' && first ? ((first = false), { status: 502 }) : undefined));
  const view = await visit();
  expect(param(FakeHls.last.source, 'stream')).toBe('stream-token');
  view.container.querySelector('video')!.currentTime = 123;
  await pass(5_000);
  for (let i = 0; i < 4; i++) await pass();
  expect(param(FakeHls.last.source, 'stream')).toBe('pass1');
  expect((FakeHls.last.config as { startPosition?: number }).startPosition).toBe(123);
});

test('a pass refused again and again opens one session more, and no row of them', async () => {
  let openings = 0;
  zapServer(11, (r) => ((r.url === '/api/v1/play/sessions' && openings++, undefined)));
  await visit();
  for (let i = 0; i < 12; i++) {
    await act(async () => FakeHls.last.refuse(401, {}));
    await pass(2_000);
    for (let j = 0; j < 4; j++) await pass();
  }
  expect(openings).toBe(2);
});

test('overtaken by another tab: the clips play, and the next one opens a session', async () => {
  let openings = 0;
  zapServer(12, (r) => {
    if (r.url !== '/api/v1/play/sessions' || ++openings > 1) return undefined;
    localStorage.setItem('chino:playingTab', 'another');
    return { status: 410, body: { error: 'session_ended', by: 'self' } };
  });
  const view = await visit();
  await pass(600_000);
  for (let i = 0; i < 4; i++) await pass();
  expect(openings).toBe(1);
  expect(param(FakeHls.last.source, 'stream')).toBe('stream-token');
  await act(async () => show(card(view, 'clip-12b')));
  for (let i = 0; i < 4; i++) await pass();
  expect(openings).toBe(2);
});

test('stopped by an admin: the screen in the pager\'s place, and no card left', async () => {
  zapServer(5, (r) => (r.url.endsWith('/beat') ? { status: 410, body: { error: 'session_ended', by: 'admin' } } : undefined));
  const view = await visit();
  await pass(30_000);
  expect(screen.getByText('this stream was stopped')).toBeTruthy();
  expect(screen.getByText('An admin of this server stopped it.')).toBeTruthy();
  expect(view.container.querySelector('video')).toBeNull();
  expect(FakeHls.last.destroyed).toBe(true);
});

test('the warm as the app starts is left out where the server keeps play sessions: it would be a stream outside one', async () => {
  const masters = (asked: Request[]) => asked.filter((r) => r.url.includes('master.m3u8')).length;
  const item = { id: 'warm-1', duration_ms: 600_000 } as KatalogItem;
  const server = playServer();
  localStorage.setItem('chino:playSessions', '1');
  renderHook(() => useZapAppStartWarm(item));
  for (let i = 0; i < 4; i++) await pass(1_000);
  expect(masters(server.asked)).toBe(0);
  cleanup();
  localStorage.removeItem('chino:playSessions');
  renderHook(() => useZapAppStartWarm(item));
  for (let i = 0; i < 4; i++) await pass(1_000);
  expect(masters(server.asked)).toBe(1);
});
