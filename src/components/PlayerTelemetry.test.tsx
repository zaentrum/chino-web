// What the player's telemetry says of a stream that failed, against a
// stand-in server and hls.js: the address that failed, without its query.

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pass } from '../test/server';
import { PlayerPage } from './PlayerPage';

const hls = vi.hoisted(() => {
  /** hls.js with no media: what the player hangs on it, and the events a test
   *  plays. */
  class FakeHls {
    static last: FakeHls;
    static isSupported = () => true;
    static Events = new Proxy({} as Record<string, string>, { get: (_, key) => String(key) });
    static ErrorTypes = FakeHls.Events;
    // Read by a player with its own error controller, as the players in a
    // play session have.
    static DefaultConfig = { errorController: class {} };
    private readonly heard = new Map<string, ((event: string, data: unknown) => void)[]>();
    levels: unknown[] = [];
    allAudioTracks: unknown[] = [];
    constructor() {
      FakeHls.last = this;
    }
    on(event: string, listener: (event: string, data: unknown) => void) {
      this.heard.set(event, [...(this.heard.get(event) ?? []), listener]);
    }
    off() {}
    emit(event: string, data: unknown) {
      (this.heard.get(event) ?? []).forEach((l) => l(event, data));
    }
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

/** A browser's storage, empty. */
function storage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

/** The bodies of the telemetry posted. */
let posted: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  posted = [];
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  // What jsdom lacks and the player uses.
  for (const m of ['load', 'pause'] as const) vi.spyOn(window.HTMLMediaElement.prototype, m).mockImplementation(() => {});
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(async () => {});
  vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.defineProperty(window.HTMLMediaElement.prototype, 'textTracks', {
    configurable: true,
    get: () => Object.assign(new EventTarget(), { length: 0 }),
  });
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  const Observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const path = String(input).split('?')[0];
    if (path === '/api/v1/play/events') posted.push(String(init?.body));
    const body =
      path === '/api/v1/me/stream-token'
        ? { stream_token: 'the-stream-token', expires_at: new Date(Date.now() + 6 * 3600_000).toISOString() }
        : path === '/api/v1/items/title-1'
          ? { id: 'title-1', type: 'movie', title: 'A title', duration_ms: 600_000 }
          : null;
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
  });
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ADDRESS = 'http://app.test/play/seg-1.m4s';

for (const [name, where] of [
  ['a fragment', { frag: { sn: 1, url: `${ADDRESS}?stream=the-stream-token` } }],
  ['a playlist', { url: `${ADDRESS}?stream=the-stream-token` }],
] as const) {
  test(`${name} that failed is told by its address without the query`, async () => {
    render(<PlayerPage itemId="title-1" />);
    for (let i = 0; i < 6; i++) await pass();
    await act(async () => hls.FakeHls.last.emit('ERROR', { type: 'NETWORK_ERROR', details: 'loadError', fatal: true, response: { code: 502 }, ...where }));
    // The events go out every 30 seconds.
    await pass(30_000);
    const events = posted.flatMap((body) => (JSON.parse(body) as { events: { kind: string; payload?: { url?: string } }[] }).events);
    expect(events.filter((e) => e.kind === 'hls_fatal').map((e) => e.payload?.url)).toEqual([ADDRESS]);
    expect(posted.join()).not.toContain('the-stream-token');
  });
}
