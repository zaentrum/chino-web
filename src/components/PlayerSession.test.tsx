// The player in its play session (spec/portal/people.md, A play session;
// spec/chino/errors.md, When an account's limits refuse), against a stand-in
// server and hls.js.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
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

test('unmounting ends the session, as going to another page of the app does', async () => {
  const server = playServer();
  const view = await open();
  view.unmount();
  expect(server.sessions()).toEqual(['POST /', 'DELETE /s1']);
});
