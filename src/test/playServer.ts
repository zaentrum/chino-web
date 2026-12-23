// The server of the player tests with a DOM: chino-api's play session routes
// and the stream token, everything else a 404 unless a test answers it. Each
// request is kept with its address and body.

import { vi } from 'vitest';

export interface Request {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
  keepalive: boolean;
}

export interface Reply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** The answer never comes. */
  never?: boolean;
  /** The answer comes once this has. */
  until?: Promise<unknown>;
}

/** A browser's storage, empty. Stubbed, since some Node versions put their
 *  own localStorage, of no use without a file, over jsdom's. */
export function emptyStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
  };
}

export function playServer() {
  const asked: Request[] = [];
  let opened = 0;
  const server = {
    asked,
    /** A test's own answer for a request; undefined for the usual one. */
    answer: null as null | ((r: Request) => Reply | undefined),
    /** "METHOD path" of every request under /api/v1/play/sessions. */
    sessions: () =>
      asked.filter((r) => r.url.startsWith('/api/v1/play/sessions')).map((r) => `${r.method} ${r.url.slice('/api/v1/play/sessions'.length) || '/'}`),
    /** The addresses asked that carry a ?stream=. */
    streamed: () => asked.filter((r) => r.url.includes('stream=')).map((r) => r.url),
  };
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const request: Request = {
      method: init?.method ?? 'GET',
      url: String(input),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null,
      keepalive: init?.keepalive === true,
    };
    asked.push(request);
    let reply = server.answer?.(request);
    // A test may only hold the usual answer back.
    const until = reply?.until;
    if (!reply || (until && reply.status === undefined)) {
      const path = request.url.split('?')[0];
      if (path === '/api/v1/me/stream-token') {
        reply = { body: { stream_token: 'stream-token', expires_at: new Date(Date.now() + 6 * 3600_000).toISOString() } };
      } else if (path === '/api/v1/play/sessions') {
        opened += 1;
        reply = { status: 201, body: { id: `s${opened}`, stream: `pass${opened}`, beatSeconds: 30 } };
      } else if (path.startsWith('/api/v1/play/sessions/')) {
        reply = { status: 204 };
      } else if (/^\/api\/v1\/items\/[^/]+$/.test(path)) {
        const id = path.slice('/api/v1/items/'.length);
        reply = { body: { id, type: 'movie', title: 'A title', duration_ms: 600_000 } };
      } else {
        reply = { status: 404 };
      }
    }
    if (reply.never) return new Promise<Response>(() => {});
    await until;
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? {}), { status, headers: reply.headers });
  });
  return server;
}
