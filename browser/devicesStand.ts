// What the browser tests of a person's own devices stand in for: the built app
// served with an invented sign-in and chino-api, its devices routes (the
// connection, which gives the place to the one that came last, and the
// answers to asks), its play sessions (one a device: opening one ends the one
// before; one may wait to take another over, and one taken over is told so as
// it beats or saves), and a video element that plays without a stream.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

export interface Connection {
  id: string;
  sub: string;
  res: ServerResponse;
  over: boolean;
  /** What the device said it can be asked. */
  can: string[];
}

export interface PlaySessionRecord {
  id: string;
  device: string;
  itemId: string;
  extraId: string | null;
  over: boolean;
  /** Taken over by another device. */
  moved: boolean;
  /** The session it waits to take over. */
  waits: string | null;
  position: number | null;
}

/** A save of a place, or a take, in the order they came. */
export type Logged =
  | { kind: 'open'; session: string; from: string | null }
  | { kind: 'save'; session: string | null; itemId: string; positionSec: number; status: number }
  | { kind: 'take'; old: string; session: string; status: number }
  | { kind: 'handover'; old: string; answer: unknown }
  | { kind: 'close'; session: string };

export const TV = {
  ref: 'd_tv',
  name: 'Living Room TV',
  kind: 'tv',
  connected: true,
  can: ['play', 'pause'],
  playing: null,
};

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
const subOf = (bearer: string | undefined) => {
  try {
    return (JSON.parse(Buffer.from(String(bearer).split('.')[1], 'base64url').toString()) as { sub: string }).sub;
  } catch {
    return '';
  }
};

export function tokenFor(origin: string, sub: string, name = sub): string {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'RS256' })}.${b64({ iss: `${origin}/idp`, sub, aud: 'chino', iat: now, exp: now + 7200, name })}.x`;
}

const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

export function devicesStand() {
  const stand = {
    connections: [] as Connection[],
    answers: [] as { id: string; sub: string; body: unknown }[],
    beats: [] as Record<string, unknown>[],
    /** Whose sign-in the identity service gives next. */
    who: 'robin',
    /** Who the hello lists. */
    devices: [TV] as unknown[],
    /** How long after a connection the hello comes. */
    helloMs: 0,
    port: 0,
    live: () => stand.connections.filter((c) => !c.over),
    say: (c: Connection, event: string, data: unknown) => c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    /** A test's own answer under /api/; undefined for the usual one. */
    answer: null as null | ((path: string) => unknown),
    /** What was asked of a device, as the server took it. */
    asks: [] as { ref: string; body: Record<string, unknown> }[],
    /** A test's own answer to an ask, after `ms`; else done at once. */
    asked: null as null | ((body: Record<string, unknown>) => { status?: number; body?: unknown; ms?: number }),
    /** Refs that are browsers: an ask of one goes to it over its connection,
     *  and its answer comes back, as chino-api passes them on. */
    relay: {} as Record<string, () => Connection | undefined>,
    /** What /api/config says of features. */
    features: { devices: true } as Record<string, boolean>,
    log: [] as Logged[],
    sessions: () => [...sessions.values()],
    /** A test's own word on a take, the n-th from 1: a status and body in
     *  place of taking, after `ms`, or `deaf`: the old device is not asked;
     *  undefined for the usual. */
    taking: null as null | ((n: number) => { status?: number; body?: unknown; ms?: number; deaf?: boolean } | undefined),
    /** Sends an ask to a connection; the id it goes by. */
    send: (c: Connection, ask: Record<string, unknown>, ms = 20_000) => {
      const id = `a${++sent}`;
      stand.say(c, 'ask', { id, from: 'Living Room TV', until: Date.now() + ms, ...ask });
      return id;
    },
    answered: (id: string) => stand.answers.filter((a) => a.id === id).map((a) => a.body as Record<string, unknown>),
    start,
    stop,
    reset,
  };
  let sent = 0;
  let takes = 0;
  /** An answer the server waits for, by its ask's id. */
  const awaited = new Map<string, (body: Record<string, unknown>) => void>();

  let dist = '';
  let server: Server;
  let opened = 0;
  /** The play sessions, by id. */
  const sessions = new Map<string, PlaySessionRecord>();

  /** `old` is taken over by `session`, as chino-api does it: its device is
   *  asked to hand it over, and waited for up to 2 s. */
  async function take(old: PlaySessionRecord | undefined, by: PlaySessionRecord | undefined, deaf = false) {
    if (!old || !by || by.over || by.waits !== old.id) return { status: 409, body: { error: 'not_waiting' } };
    const holder = deaf ? undefined : stand.live().find((c) => `${c.sub}/${c.id}` === old.device);
    let state = old.over ? 'paused' : 'playing';
    let positionSec = old.position;
    if (holder && !old.over) {
      const answer = await new Promise<Record<string, unknown> | null>((done) => {
        const id = stand.send(holder, { do: 'handover', itemId: old.itemId, extraId: old.extraId }, 2_000);
        awaited.set(id, done);
        setTimeout(() => done(null), 2_000);
      });
      stand.log.push({ kind: 'handover', old: old.id, answer });
      if (answer?.done) {
        state = String(answer.state);
        positionSec = Number(answer.positionSec);
      }
    }
    old.over = true;
    old.moved = true;
    by.waits = null;
    return { status: 200, body: { positionSec, state } };
  }

  /** What a session that was taken over is told. */
  const gone = { error: 'session_ended', by: 'self', moved: true };

  function reset() {
    sessions.clear();
    stand.features = { devices: true };
    stand.log.length = 0;
    stand.taking = null;
    takes = 0;
    awaited.clear();
    stand.connections.length = 0;
    stand.answers.length = 0;
    stand.beats.length = 0;
    stand.who = 'robin';
    stand.devices = [TV];
    stand.helloMs = 0;
    stand.answer = null;
    stand.asks.length = 0;
    stand.asked = null;
    stand.relay = {};
  }

  function usual(path: string, origin: string): unknown {
    if (path === '/api/config') {
      return { apiBase: '', oidcEnabled: true, oidcIssuer: `${origin}/idp`, oidcClientId: { web: 'chino' }, features: stand.features };
    }
    if (path === '/idp/.well-known/openid-configuration') {
      return { issuer: `${origin}/idp`, authorization_endpoint: `${origin}/idp/authorize`, token_endpoint: `${origin}/idp/token` };
    }
    if (path === '/idp/token') {
      const token = tokenFor(origin, stand.who);
      return { access_token: token, id_token: token, token_type: 'Bearer', expires_in: 7200, scope: 'openid' };
    }
    if (path === '/api/v1/me/stream-token') return { stream_token: 't', expires_at: new Date(Date.now() + 3_600_000).toISOString() };
    if (/^\/api\/v1\/items\/[^/]+$/.test(path)) return { id: 'title-1', type: 'movie', title: 'Pioneer One', duration_ms: 600_000 };
    if (path.endsWith('/play/info')) return { mode: 'packaged', duration_ms: 600_000 };
    return undefined;
  }

  async function start(): Promise<void> {
    dist = mkdtempSync(join(tmpdir(), 'devices-'));
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error']);
    server = createServer((req, res) => {
      const origin = `http://${req.headers.host}`;
      const url = new URL(req.url ?? '/', origin);
      const path = url.pathname;
      if (path === '/idp/authorize') {
        const back = new URLSearchParams({ code: 'c', state: url.searchParams.get('state') ?? '' });
        return void res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?${back}` }).end();
      }
      if (path.startsWith('/api/') || path.startsWith('/idp/')) {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          const bearer = req.headers.authorization?.replace('Bearer ', '');
          const json = (status: number, out?: unknown) => {
            res.writeHead(status, { 'content-type': 'application/json' });
            res.end(out === undefined ? undefined : JSON.stringify(out));
          };
          if (path === '/api/v1/me/devices/connect') {
            const said = JSON.parse(body) as { device: { id: string }; can?: string[] };
            const id = said.device.id;
            const connection = { id, sub: subOf(bearer), res, over: false, can: said.can ?? [] };
            for (const before of stand.live()) {
              if (before.id === id && before.sub === connection.sub) {
                before.over = true;
                before.res.end(': replaced\n\n');
              }
            }
            stand.connections.push(connection);
            res.on('close', () => (connection.over = true));
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
            const arrived = Date.now();
            const greet = () => connection.over || stand.say(connection, 'hello', { arrived, ref: 'd_me', devices: stand.devices });
            if (stand.helloMs) {
              res.flushHeaders();
              setTimeout(greet, stand.helloMs);
            } else greet();
            return;
          }
          const asked = path.match(/^\/api\/v1\/me\/devices\/asks\/(.+)$/);
          if (asked) {
            stand.answers.push({ id: asked[1], sub: subOf(bearer), body: JSON.parse(body) });
            awaited.get(asked[1])?.(JSON.parse(body) as Record<string, unknown>);
            return json(204);
          }
          const ask = path.match(/^\/api\/v1\/me\/devices\/([^/]+)\/ask$/);
          if (ask) {
            const sent = JSON.parse(body) as Record<string, unknown>;
            stand.asks.push({ ref: ask[1], body: sent });
            const to = stand.relay[ask[1]]?.();
            if (to) {
              const id = stand.send(to, sent, sent.do === 'start' ? 20_000 : 3_000);
              awaited.set(id, (answer) =>
                answer.done
                  ? json(200, { state: answer.state, positionSec: answer.positionSec })
                  : json(409, { error: 'device_refused', reason: answer.reason }),
              );
              return;
            }
            const given = stand.asked?.(sent) ?? {};
            const reply = () => json(given.status ?? 200, given.body ?? { state: 'playing', positionSec: 610 });
            return void (given.ms ? setTimeout(reply, given.ms) : reply());
          }
          if (path === '/api/v1/play/sessions') {
            // One a device: the one the same person had on it ends.
            const opening = JSON.parse(body) as { device: { id: string }; itemId: string; extraId: string | null; from?: string };
            const device = `${subOf(bearer)}/${opening.device.id}`;
            for (const before of sessions.values()) if (before.device === device) before.over = true;
            const id = `s${++opened}`;
            const old = opening.from ? sessions.get(opening.from) : undefined;
            const waits = old && !old.moved && old.device !== device && old.device.startsWith(`${subOf(bearer)}/`) ? old.id : null;
            sessions.set(id, { id, device, itemId: opening.itemId, extraId: opening.extraId, over: false, moved: false, waits, position: null });
            stand.log.push({ kind: 'open', session: id, from: waits });
            return json(201, { id, stream: 'pass', beatSeconds: 30, ...(opening.from ? { from: waits } : {}) });
          }
          if (path.startsWith('/api/v1/play/sessions/')) {
            const session = sessions.get(path.split('/')[5]);
            if (path.endsWith('/take')) {
              const own = (JSON.parse(body) as { session: string }).session;
              const word = stand.taking?.(++takes);
              void (async () => {
                if (word?.ms) await new Promise((done) => setTimeout(done, word.ms));
                const out = word?.status ? { status: word.status, body: word.body } : await take(session, sessions.get(own), word?.deaf);
                stand.log.push({ kind: 'take', old: path.split('/')[5], session: own, status: out.status });
                json(out.status, out.body);
              })();
              return;
            }
            if (req.method === 'DELETE') {
              if (session) session.over = true;
              stand.log.push({ kind: 'close', session: path.split('/')[5] });
              return json(204);
            }
            if (!path.endsWith('/beat')) return json(204);
            if (session?.moved) return json(410, gone);
            if (session?.over) return json(410, { error: 'session_ended', by: 'self' });
            const beat = JSON.parse(body) as Record<string, unknown>;
            stand.beats.push(beat);
            if (session && typeof beat.positionSec === 'number') session.position = beat.positionSec;
            return json(204);
          }
          const progress = path.match(/^\/api\/v1\/items\/([^/]+)\/progress$/);
          if (progress && req.method === 'POST') {
            const save = JSON.parse(body) as { position_sec: number; session?: string };
            const session = save.session ? sessions.get(save.session) : undefined;
            const status = session?.moved ? 410 : 204;
            if (session && status === 204) session.position = save.position_sec;
            stand.log.push({ kind: 'save', session: save.session ?? null, itemId: progress[1], positionSec: save.position_sec, status });
            return json(status, status === 410 ? gone : undefined);
          }
          const out = stand.answer?.(path) ?? usual(path, origin);
          return json(out === undefined ? 404 : 200, out ?? {});
        });
        return;
      }
      let file = join(dist, path);
      if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
      const ext = extname(file);
      res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream' });
      if (['.css', '.html', '.js'].includes(ext)) return void res.end(readFileSync(file, 'utf8').replaceAll('/__BASE__/', '/').replaceAll('/__BASE__', ''));
      res.end(readFileSync(file));
    });
    await new Promise<void>((resolve) => server.listen(Number(process.env.BROWSER_PORT ?? 0), '127.0.0.1', resolve));
    stand.port = (server.address() as AddressInfo).port;
  }

  function stop(): void {
    server?.closeAllConnections();
    server?.close();
    if (dist) rmSync(dist, { recursive: true, force: true });
  }

  return stand;
}

/** A video that plays without a stream: play and pause as the element says
 *  them, with a length and a place. Runs in the page. */
export function standInVideo() {
  Object.defineProperty(window, 'MediaSource', { configurable: true, value: undefined });
  Object.defineProperty(window, 'ManagedMediaSource', { configurable: true, value: undefined });
  const of = new WeakMap<HTMLMediaElement, { paused: boolean; at: number }>();
  const state = (v: HTMLMediaElement) => of.get(v) ?? of.set(v, { paused: true, at: 0 }).get(v)!;
  const fire = (v: HTMLMediaElement, ...names: string[]) => queueMicrotask(() => names.forEach((n) => v.dispatchEvent(new Event(n))));
  const proto = HTMLMediaElement.prototype;
  proto.canPlayType = () => 'probably';
  proto.load = () => {};
  proto.play = function play(this: HTMLMediaElement) {
    if (state(this).paused) {
      state(this).paused = false;
      fire(this, 'play', 'playing');
    }
    return Promise.resolve();
  };
  proto.pause = function pause(this: HTMLMediaElement) {
    if (!state(this).paused) {
      state(this).paused = true;
      fire(this, 'pause');
    }
  };
  Object.defineProperties(proto, {
    src: {
      configurable: true,
      get: () => '',
      set(this: HTMLMediaElement) {
        // A test may have the source take its time.
        const wait = (window as unknown as { loadMs?: number }).loadMs;
        if (wait) setTimeout(() => fire(this, 'loadedmetadata', 'loadeddata', 'canplay'), wait);
        else fire(this, 'loadedmetadata', 'loadeddata', 'canplay');
      },
    },
    paused: {
      configurable: true,
      get(this: HTMLMediaElement) {
        return state(this).paused;
      },
    },
    currentTime: {
      configurable: true,
      get(this: HTMLMediaElement) {
        return state(this).at;
      },
      set(this: HTMLMediaElement, v: number) {
        state(this).at = v;
      },
    },
    duration: { configurable: true, get: () => 600 },
    readyState: { configurable: true, get: () => 4 },
  });
  (window as unknown as { catalogs: number }).catalogs = 0;
  window.addEventListener('chino:catalog-updated', () => (window as unknown as { catalogs: number }).catalogs++);
}
