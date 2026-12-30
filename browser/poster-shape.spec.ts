// The poster on a title's page is 2:3 and stands at the top of its row,
// however long the text beside it is, also with the full cast open; the
// placeholder of a title without a poster has the same size. The app is
// built as it ships and served with a sign-in and a chino-api of invented
// data.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

/** A picture of a poster's shape: a frame and a circle, so a cut shows. */
const POSTER =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600">' +
  '<rect width="400" height="600" fill="#31546b"/>' +
  '<rect x="12" y="12" width="376" height="576" fill="none" stroke="#f2c14e" stroke-width="16"/>' +
  '<circle cx="200" cy="300" r="150" fill="#f2c14e"/></svg>';

const CREW = ['creator', 'director', 'writer', 'producer', 'composer', 'cinematographer', 'editor'];

const title = (id: string, name: string, poster?: string) => ({
  id,
  type: 'movie',
  title: name,
  year: 2019,
  genres: ['Drama'],
  duration_ms: 5_400_000,
  poster_url: poster,
  description: Array.from({ length: 12 }, () => 'A keeper follows a stack of unsent letters up the coast.').join(' '),
  cast: [
    ...Array.from({ length: 30 }, (_, i) => ({ name: `Player Number ${i + 1}`, role: 'actor', character: `Keeper ${i + 1}` })),
    ...CREW.flatMap((role) => [1, 2].map((n) => ({ name: `Hand ${role} ${n}`, role }))),
  ],
});

function answer(path: string, origin: string): unknown {
  if (path === '/api/config') {
    return { apiBase: '', oidcEnabled: true, oidcIssuer: `${origin}/idp`, oidcClientId: { web: 'chino' }, features: {} };
  }
  if (path === '/idp/.well-known/openid-configuration') {
    return { issuer: `${origin}/idp`, authorization_endpoint: `${origin}/idp/authorize`, token_endpoint: `${origin}/idp/token` };
  }
  if (path === '/idp/token') {
    const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const token = `${b64({ alg: 'RS256' })}.${b64({ iss: `${origin}/idp`, sub: 'robin', aud: 'chino', iat: now, exp: now + 7200, name: 'Robin Hale', email: 'robin@example.com' })}.x`;
    return { access_token: token, id_token: token, token_type: 'Bearer', expires_in: 7200, scope: 'openid' };
  }
  if (path === '/api/v1/me/stream-token') return { stream_token: 't', expires_at: new Date(Date.now() + 3_600_000).toISOString() };
  if (path === '/api/v1/items/m1') return title('m1', 'The Marzipan Barometer', `${origin}/art/poster.svg`);
  if (path === '/api/v1/items/m2') return title('m2', 'Quibbleton Teapots');
  return undefined;
}

const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

let dist = '';
let server: Server;
let origin = '';

test.beforeAll(async () => {
  test.setTimeout(180_000);
  dist = mkdtempSync(join(tmpdir(), 'poster-'));
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error']);
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', origin);
    const path = url.pathname;
    if (path === '/idp/authorize') {
      const back = new URLSearchParams({ code: 'c', state: url.searchParams.get('state') ?? '' });
      return void res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?${back}` }).end();
    }
    if (path === '/art/poster.svg') return void res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(POSTER);
    if (path.startsWith('/api/') || path.startsWith('/idp/')) {
      const out = answer(path, origin);
      res.writeHead(out === undefined ? 404 : 200, { 'content-type': 'application/json' });
      return void res.end(JSON.stringify(out ?? {}));
    }
    let file = join(dist, path);
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
    const ext = extname(file);
    res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream' });
    if (['.css', '.html', '.js'].includes(ext)) return void res.end(readFileSync(file, 'utf8').replaceAll('/__BASE__/', '/').replaceAll('/__BASE__', ''));
    res.end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => {
  server?.closeAllConnections();
  server?.close();
  if (dist) rmSync(dist, { recursive: true, force: true });
});

test.use({ serviceWorkers: 'block', locale: 'en-GB' });

/** Signs in, then opens the page. */
async function open(page: Page, path: string) {
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('oidc.user:')));
  await page.goto(`${origin}${path}`);
}

/** The poster's place on the page, and the height of the text beside or below it. */
const measure = (page: Page) =>
  page.getByRole('heading', { level: 1 }).evaluate((h1) => {
    const text = h1.parentElement!;
    const poster = text.previousElementSibling!;
    const box = poster.getBoundingClientRect();
    return {
      tag: poster.tagName,
      width: box.width,
      height: box.height,
      top: box.top + window.scrollY,
      text: text.getBoundingClientRect().height,
    };
  });

const SCREENS = [
  { width: 390, height: 844, poster: [192, 288] },
  { width: 768, height: 1024, poster: [256, 384] },
  { width: 1440, height: 900, poster: [256, 384] },
];

for (const { width, height, poster } of SCREENS) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height } });

    for (const [path, what, tag] of [['/i/m1', 'picture', 'IMG'], ['/i/m2', 'placeholder', 'DIV']]) {
      test(`the poster is 2:3 beside a long text: ${what}`, async ({ page }) => {
        await open(page, path);
        const full = page.getByRole('button', { name: 'Full cast (30)' });
        await expect(full).toBeVisible();
        if (tag === 'IMG') await expect(page.locator('img[src*="/art/poster.svg"]')).toHaveCSS('opacity', '1');

        const closed = await measure(page);
        expect(closed.tag).toBe(tag);
        expect(closed.text).toBeGreaterThan(poster[1]);
        expect([closed.width, closed.height]).toEqual(poster);

        await full.click();
        await expect(page.getByRole('button', { name: 'Show less' })).toBeVisible();
        const opened = await measure(page);
        expect(opened.text).toBeGreaterThan(closed.text);
        expect([opened.width, opened.height]).toEqual(poster);
        expect(opened.top).toBe(closed.top);
      });
    }
  });
}
