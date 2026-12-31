// The stand of wrong-menu.spec.ts: the built app, a sign-in and a chino-api of
// invented titles with drawn pictures, whose answers to a press the test sets.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

export interface Stand {
  origin: string;
  /** `features` of /api/config. */
  features: Record<string, unknown>;
  /** `wrong` of each title as read; absent where not named. */
  wrong: Record<string, string | null>;
  /** Marked as watched, so that a title's row has mark again too. */
  watched: boolean;
  /** With a trailer this server plays. */
  trailer: boolean;
  /** What the next presses answer: a status, or not until `release`; none
   *  left, 200 and the state the press asks. */
  answers: (number | 'held')[];
  /** The presses that arrived, "PUT m1". */
  presses: string[];
  /** Answers the presses held, with `status`. */
  release(status?: number): void;
  /** As it started. */
  reset(): void;
  close(): void;
}

const title = (id: string, type: string, name: string) => ({
  id,
  type,
  title: name,
  year: 2014,
  rating: 6.6,
  genres: ['Drama'],
  description: 'A keeper follows a stack of unsent letters up the coast.',
  duration_ms: 8_460_000,
  poster_url: `/api/v1/items/${id}/poster`,
  backdrop_url: `/api/v1/items/${id}/backdrop`,
});

const TITLES: Record<string, ReturnType<typeof title>> = {
  m1: title('m1', 'movie', 'The Marzipan Barometer'),
  m2: title('m2', 'movie', 'Gravel Lantern'),
  s1: title('s1', 'series', 'Quibbleton Teapots'),
};

const episode = (n: number) => ({
  ...title(`e${n}`, 'episode', ['The Tin Whistle', 'Low Water'][n - 1]),
  parent_id: 's1',
  season_number: 1,
  episode_number: n,
  duration_ms: 2_460_000,
});

/** A picture drawn here: a lighthouse at dusk. */
function picture(res: ServerResponse, wide: boolean) {
  const [w, h] = wide ? [1600, 700] : [400, 600];
  res.writeHead(200, { 'content-type': 'image/svg+xml' });
  res.end(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<defs><radialGradient id="l" cx="0.65" cy="0.3" r="0.7"><stop offset="0" stop-color="#7d93b8"/><stop offset="1" stop-color="#1b2436"/></radialGradient></defs>` +
      `<rect width="${w}" height="${h}" fill="url(#l)"/>` +
      `<rect y="${h * 0.62}" width="${w}" height="${h * 0.38}" fill="#121a2a" opacity="0.6"/>` +
      `<rect x="${w * 0.66}" y="${h * 0.28}" width="${w * 0.07}" height="${h * 0.42}" fill="#0f1626" opacity="0.7"/></svg>`,
  );
}

const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/** Builds the app and serves it with the invented server, from the
 *  repository's folder. */
export async function stand(): Promise<Stand> {
  const dist = mkdtempSync(join(tmpdir(), 'wrong-'));
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error']);

  let held: ((status: number) => void)[] = [];
  let server: Server | null = null;
  const out: Stand = {
    origin: '',
    features: {},
    wrong: {},
    watched: false,
    trailer: false,
    answers: [],
    presses: [],
    release(status = 200) {
      held.splice(0).forEach((answer) => answer(status));
    },
    reset() {
      out.release(500);
      Object.assign(out, { features: { wrongTitle: true }, wrong: {}, watched: false, trailer: false, answers: [], presses: [] });
      held = [];
    },
    close() {
      server?.closeAllConnections();
      server?.close();
      rmSync(dist, { recursive: true, force: true });
    },
  };
  out.reset();

  const read = (id: string) => ({
    ...(id in out.wrong ? { wrong: out.wrong[id] } : {}),
    ...(out.watched ? { watched_at: '2026-12-12T20:00:00Z' } : {}),
  });

  function answer(path: string): unknown {
    let m: RegExpExecArray | null;
    if (path === '/api/config') {
      return { apiBase: '', oidcEnabled: true, oidcIssuer: `${out.origin}/idp`, oidcClientId: { web: 'chino' }, features: out.features };
    }
    if (path === '/idp/.well-known/openid-configuration') {
      return { issuer: `${out.origin}/idp`, authorization_endpoint: `${out.origin}/idp/authorize`, token_endpoint: `${out.origin}/idp/token` };
    }
    if (path === '/idp/token') {
      const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
      const now = Math.floor(Date.now() / 1000);
      const token = `${b64({ alg: 'RS256' })}.${b64({ iss: `${out.origin}/idp`, sub: 'robin', aud: 'chino', iat: now, exp: now + 7200, name: 'Robin Hale', email: 'robin@example.com' })}.x`;
      return { access_token: token, id_token: token, token_type: 'Bearer', expires_in: 7200, scope: 'openid' };
    }
    if (path === '/api/v1/me/stream-token') return { stream_token: 't', expires_at: new Date(Date.now() + 3_600_000).toISOString() };
    if (path === '/api/v1/series/s1/episodes') {
      return { seasons: [{ season: 1, episodes: [1, 2].map((n) => ({ ...episode(n), ...read(`e${n}`) })) }] };
    }
    if ((m = /^\/api\/v1\/items\/(\w+)$/.exec(path)) && TITLES[m[1]]) {
      const extras = out.trailer ? { extras: [{ id: 'x1', kind: 'trailer', title: 'Trailer', local: true, play_path: '/x1' }] } : {};
      return { ...TITLES[m[1]], ...extras, ...read(m[1]) };
    }
    return undefined;
  }

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', out.origin);
    const path = url.pathname;
    if (path === '/idp/authorize') {
      const back = new URLSearchParams({ code: 'c', state: url.searchParams.get('state') ?? '' });
      return void res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?${back}` }).end();
    }
    const press = /^\/api\/v1\/items\/(\w+)\/wrong$/.exec(path);
    if (press) {
      const id = press[1];
      out.presses.push(`${req.method} ${id}`);
      const give = (status: number) => {
        if (status !== 200) return json(res, status, { error: 'no' });
        out.wrong[id] = req.method === 'PUT' ? 'reported' : null;
        json(res, 200, { state: out.wrong[id] });
      };
      const next = out.answers.shift() ?? 200;
      if (next === 'held') return void held.push(give);
      return void give(next);
    }
    const art = /\/(poster|backdrop)$/.exec(path);
    if (art) return picture(res, art[1] === 'backdrop');
    if (path.startsWith('/api/') || path.startsWith('/idp/')) {
      const body = answer(path);
      return void json(res, body === undefined ? 404 : 200, body ?? {});
    }
    let file = join(dist, path);
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
    const ext = extname(file);
    res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream' });
    if (['.css', '.html', '.js'].includes(ext)) return void res.end(readFileSync(file, 'utf8').replaceAll('/__BASE__/', '/').replaceAll('/__BASE__', ''));
    res.end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  out.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return out;
}
