// The settings and account pages as drawn (docs/chino, settings 16.3, 16.5;
// 16.C1, 16.C12, 16.C35): the columns, the switch at the end of its line and
// pressed by keyboard, the sizes of the controls on a phone. The app is built
// as it ships and served with a sign-in and a chino-api of invented data.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const FEATURES = { feedback: true, watchlist_kinds: true, home_rows: true, playback_settings: true };

/** The account's settings, as this chino-api keeps them, and what was sent. */
let kept: Record<string, unknown>;
let sent: string[];

function answer(path: string, origin: string): unknown {
  if (path === '/api/config') {
    return { apiBase: '', oidcEnabled: true, oidcIssuer: `${origin}/idp`, oidcClientId: { web: 'chino' }, features: FEATURES };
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
  if (path === '/api/v1/subtitles/languages') return { languages: ['en', 'de'] };
  if (path === '/api/v1/me/settings') return kept;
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
  dist = mkdtempSync(join(tmpdir(), 'settings-'));
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error']);
  server = createServer((req, res) => {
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
        if (req.method === 'PATCH') {
          sent.push(body);
          const fields = JSON.parse(body);
          if (!('home_rows_hidden' in fields)) Object.assign(kept, fields);
        }
        const out = answer(path, origin);
        res.writeHead(out === undefined ? 404 : 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out ?? {}));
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
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => {
  server?.closeAllConnections();
  server?.close();
  if (dist) rmSync(dist, { recursive: true, force: true });
});

test.beforeEach(() => {
  kept = {
    language: null,
    watchlist_by_kind: false,
    home_rows_hidden: [],
    audio_language: null,
    subtitle_language: null,
    auto_skip_intro: null,
    auto_play_next: null,
    countdown_seconds: null,
  };
  sent = [];
});

test.use({ serviceWorkers: 'block', locale: 'en-GB' });

/** Signs in, then opens the page. */
async function open(page: Page, path: string) {
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('oidc.user:')));
  await page.goto(`${origin}${path}`);
}

const box = async (page: Page, name: string) => (await page.getByRole('heading', { level: 2, name }).locator('xpath=ancestor::section').boundingBox())!;

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('16.C1: two columns, language alone in the left one', async ({ page }) => {
    await open(page, '/settings');
    const language = await box(page, 'language');
    for (const name of ['binge watching', 'watchlist', 'home rows', 'feedback', 'about']) {
      expect((await box(page, name)).x, name).toBeGreaterThan(language.x + language.width);
    }
    expect((await box(page, 'binge watching')).y).toBe(language.y);
  });

  test('16.C35: a switch at the end of its line, flipped by Space and by a press on its name, sent each time', async ({ page }) => {
    await open(page, '/settings');
    const control = page.getByRole('switch', { name: 'Auto-skip intros' });
    await expect(control).toBeChecked();
    const card = await box(page, 'binge watching');
    const line = page.locator('label', { has: control });
    const track = (await line.locator('.nc-switch__track').boundingBox())!;
    const name = (await line.getByText('Auto-skip intros').boundingBox())!;
    expect(name.x).toBeLessThan(track.x);
    expect(card.x + card.width - (track.x + track.width)).toBeLessThanOrEqual(20);

    await control.focus();
    await page.keyboard.press('Space');
    await expect(control).not.toBeChecked();
    await page.keyboard.press('Space');
    await expect(control).toBeChecked();
    await line.getByText('Auto-skip intros').click();
    await expect(control).not.toBeChecked();
    await expect.poll(() => sent).toEqual(['{"auto_skip_intro":false}', '{"auto_skip_intro":true}', '{"auto_skip_intro":false}']);
  });

  test('16.C3: a letter typed again walks a closed language list: the next one each time', async ({ page }) => {
    await open(page, '/settings');
    const audio = page.getByRole('combobox', { name: 'Audio' });
    await audio.focus();
    const walked: string[] = [];
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('s');
      walked.push(await audio.evaluate((s: HTMLSelectElement) => s.selectedOptions[0].text));
    }
    expect(walked).toEqual(['Serbian', 'Sinhala', 'Slovak', 'Slovenian', 'Somali', 'Spanish', 'Swahili', 'Swedish']);
  });

  test('16.C12: the account page’s buttons in one line', async ({ page }) => {
    await open(page, '/me');
    const out = (await page.getByRole('button', { name: 'sign out' }).boundingBox())!;
    const remove = (await page.getByRole('button', { name: 'delete account' }).boundingBox())!;
    expect(remove.y).toBe(out.y);
    expect(remove.x).toBeGreaterThan(out.x + out.width);
  });
});

test.describe('on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('16.C1: one column, nothing wider than the screen', async ({ page }) => {
    await open(page, '/settings');
    const language = await box(page, 'language');
    expect((await box(page, 'binge watching')).x).toBe(language.x);
    expect((await box(page, 'binge watching')).y).toBeGreaterThan(language.y + language.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test('a finger’s controls: every switch’s line and every select 42 px or more', async ({ page }) => {
    await open(page, '/settings');
    await expect(page.getByRole('switch')).toHaveCount(8);
    for (const line of await page.locator('label.nc-switch').all()) {
      expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(42);
    }
    await expect(page.getByRole('combobox')).toHaveCount(3);
    for (const control of await page.getByRole('combobox').all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(42);
    }
  });

  test('16.C12: the account page’s buttons across the width, one under the other', async ({ page }) => {
    await open(page, '/me');
    const out = (await page.getByRole('button', { name: 'sign out' }).boundingBox())!;
    const remove = (await page.getByRole('button', { name: 'delete account' }).boundingBox())!;
    expect(remove.y).toBeGreaterThan(out.y + out.height);
    for (const b of [out, remove]) expect(b.width).toBeGreaterThanOrEqual(390 - 2 * 24);
  });
});
