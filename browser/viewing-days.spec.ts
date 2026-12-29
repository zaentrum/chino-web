// A long list of viewing days (change 6.C30), as drawn: the three newest, the
// box that opens and scrolls inside itself, by keyboard too, and an episode
// row's text. The app is built as it ships and served with a sign-in and a
// chino-api of invented data.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

/** Fifteen days, newest first: the 28th of each month back from November 2026. */
const DAYS = Array.from({ length: 15 }, (_, i) => new Date(Date.UTC(2026, 10 - i, 28)).toISOString().slice(0, 10));

const title = (id: string, type: string, name: string) => ({
  id,
  type,
  title: name,
  year: 2019,
  genres: ['Drama'],
  description: 'A keeper follows a stack of unsent letters up the coast.',
  duration_ms: 5_400_000,
});
const episode = (n: number) => ({
  ...title(`e${n}`, 'episode', `Part ${n}`),
  parent_id: 's1',
  season_number: 1,
  episode_number: n,
  duration_ms: 2_460_000,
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
  if (path === '/api/v1/items/m1') return title('m1', 'movie', 'The Marzipan Barometer');
  if (path === '/api/v1/items/s1') return title('s1', 'series', 'Quibbleton Teapots');
  if (path === '/api/v1/series/s1/episodes') return { seasons: [{ season: 1, episodes: [episode(1), episode(2)] }] };
  if (path === '/api/v1/me/items/m1/viewings') return { count: DAYS.length, days: DAYS, all_accounts: 21 };
  if (path === '/api/v1/me/items/s1/viewings') {
    return {
      count: DAYS.length,
      days: DAYS,
      all_accounts: 17.5,
      episodes: { e1: { count: DAYS.length, days: DAYS }, e2: { count: 2, days: DAYS.slice(0, 2) } },
      episodes_all_accounts: { e1: 21, e2: 4 },
    };
  }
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
  dist = mkdtempSync(join(tmpdir(), 'days-'));
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error']);
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', origin);
    const path = url.pathname;
    if (path === '/idp/authorize') {
      const back = new URLSearchParams({ code: 'c', state: url.searchParams.get('state') ?? '' });
      return void res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?${back}` }).end();
    }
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

const SCREENS = {
  'on a computer': { viewport: { width: 1280, height: 900 } },
  'on a phone held upright': { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

for (const [screen, use] of Object.entries(SCREENS)) {
  test.describe(screen, () => {
    test.use(use);

    for (const [path, heading] of [['/i/m1', 'watched 15 times'], ['/i/s1', 'watched through 15 times']]) {
      test(`6.C30: ${path}: 3 days, then all in a box scrolled by keyboard, then 3 again`, async ({ page }) => {
        await open(page, path);
        const more = page.getByRole('button', { name: 'and 12 more' });
        const list = page.getByRole('list').filter({ hasText: '28 nov 2026' }).first();
        await expect(more).toBeVisible();
        await expect(list.getByRole('listitem')).toHaveText(['28 nov 2026', '28 oct 2026', '28 sep 2026']);

        await more.focus();
        await page.keyboard.press('Enter');
        const box = page.getByRole('list', { name: heading, exact: true });
        const less = page.getByRole('button', { name: 'show less' });
        await expect(less).toBeFocused();
        await expect(box.getByRole('listitem')).toHaveCount(15);
        const height = () => box.evaluate((el) => [el.clientHeight, el.scrollHeight, el.scrollTop]);
        const [seen, all] = await height();
        expect(seen).toBeLessThanOrEqual(140);
        expect(all).toBeGreaterThan(2 * seen);

        await page.keyboard.press('Shift+Tab');
        await expect(box).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect.poll(async () => (await height())[2]).toBeGreaterThan(0);
        await page.keyboard.press('End');
        await expect.poll(async () => (await height())[2]).toBe(all - seen);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(use.viewport.width);

        await less.press('Space');
        await expect(more).toBeFocused();
        await expect(list.getByRole('listitem')).toHaveCount(3);
      });
    }

    test('6.C30: an episode row says "and 12 more" as text the keyboard passes by', async ({ page }) => {
      await open(page, '/i/s1');
      const row = page.getByRole('group', { name: 'S01E01 Part 1' }).locator('xpath=..');
      await expect(row.getByText('and 12 more')).toBeVisible();
      await expect(row.getByRole('listitem')).toHaveCount(3);
      await expect(row.getByRole('button', { name: /more$/ })).toHaveCount(0);
      expect(await row.getByText('and 12 more').evaluate((el) => (el as HTMLElement).tabIndex)).toBe(-1);
    });
  });
}
