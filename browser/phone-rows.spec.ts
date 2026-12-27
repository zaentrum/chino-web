// A phone held upright, 360 and 390 px wide: the watch history's episode rows,
// the buttons of a watched film, series and episode, the poster under back and
// home, and the names under posters. The app is built as it ships and served with a sign-in and a
// chino-api of invented data; every size is measured in the browser.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const WIDTHS = [360, 390];

const LONG_SHOW = 'Die außergewöhnlichen Donaudampfschifffahrtsgeschichten';
const SHOWS: Record<string, string> = { s1: 'Harbour Watch', s2: LONG_SHOW };

const movie = (id: string, title: string) => ({
  id,
  type: 'movie',
  title,
  year: 2017,
  rating: 8.1,
  genres: ['Drama'],
  description: 'A keeper follows a stack of unsent letters up the coast.',
  duration_ms: 7_620_000,
  watched_at: '2026-12-19T20:00:00Z',
  poster_url: `/api/v1/items/${id}/poster`,
  backdrop_url: `/api/v1/items/${id}/backdrop`,
});
const MOVIES: Record<string, unknown> = {
  m1: movie('m1', 'Glass Orchard'),
  m2: { ...movie('m2', 'Winter Cartographer'), extras: [{ id: 'x1', kind: 'trailer', title: 'Trailer', local: true, play_path: '/x1' }] },
};

const episode = (show: string, season: number, n: number) => ({
  id: `${show}-${season}-${n}`,
  type: 'episode',
  title: 'The Harbour Master',
  parent_id: show,
  season_number: season,
  episode_number: n,
  duration_ms: 2_640_000,
  description: 'A boat comes back without its crew, and the watch has one night to learn why.',
  poster_url: `/api/v1/items/${show}-${season}-${n}/poster`,
  backdrop_url: `/api/v1/items/${show}-${season}-${n}/backdrop`,
  watched_at: '2026-12-12T20:00:00Z',
});

// A grid's and a row's posters: a name of two words, and a long one.
const SHORT = 'Low Tide';
const LONG_FILM = 'The Winter Cartographer and the Letters at Low Water';
const POSTERS = [SHORT, LONG_FILM, 'Copper Sky', 'Slow River'].map((title, i) => movie(`p${i}`, title));

// Season 12, and an episode number of three digits.
const HISTORY = [episode('s1', 1, 2), episode('s2', 12, 102), movie('m1', 'Glass Orchard')].map((item, i) => ({
  ...item,
  viewing_id: 100 + i,
  watched_at: `2026-12-${19 - i}T20:00:00Z`,
}));

function answer(path: string, origin: string): unknown {
  let m: RegExpExecArray | null;
  if (path === '/api/config') {
    return { apiBase: '', oidcEnabled: true, oidcIssuer: `${origin}/idp`, oidcClientId: { web: 'chino' }, features: {} };
  }
  if (path === '/idp/.well-known/openid-configuration') {
    return { issuer: `${origin}/idp`, authorization_endpoint: `${origin}/idp/authorize`, token_endpoint: `${origin}/idp/token` };
  }
  if (path === '/idp/token') {
    const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const token = `${b64({ alg: 'RS256' })}.${b64({ iss: `${origin}/idp`, sub: 'robin', aud: 'chino', iat: now, exp: now + 7200 })}.x`;
    return { access_token: token, id_token: token, token_type: 'Bearer', expires_in: 7200, scope: 'openid' };
  }
  if (path === '/api/v1/me/stream-token') return { stream_token: 't', expires_at: new Date(Date.now() + 3_600_000).toISOString() };
  if (path === '/api/v1/items') return { items: POSTERS, total: POSTERS.length };
  if (/\/similar$/.test(path)) return { items: POSTERS };
  if (path === '/api/v1/me/viewings/months') return { months: [{ month: '2026-12', count: HISTORY.length }] };
  if (path === '/api/v1/me/viewings') return { items: HISTORY };
  if ((m = /^\/api\/v1\/me\/items\/([^/]+)\/viewings$/.exec(path))) return { count: 1, days: ['2026-12-19'] };
  if ((m = /^\/api\/v1\/series\/([^/]+)\/episodes$/.exec(path))) {
    return { seasons: [{ season: 12, episodes: [episode(m[1], 12, 9), episode(m[1], 12, 102)] }] };
  }
  if ((m = /^\/api\/v1\/items\/([^/]+)\/progress$/.exec(path))) return { position_sec: 0, duration_sec: 0 };
  if ((m = /^\/api\/v1\/items\/([^/]+)$/.exec(path))) {
    const id = m[1];
    if (SHOWS[id]) return { ...movie(id, SHOWS[id]), type: 'series' };
    return MOVIES[id];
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

const picture = (res: ServerResponse, wide: boolean) => {
  res.writeHead(200, { 'content-type': 'image/svg+xml' });
  res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide ? 320 : 200}" height="${wide ? 180 : 300}"><rect width="100%" height="100%" fill="#357"/></svg>`);
};

let dist = '';
let server: Server;
let origin = '';

test.beforeAll(async () => {
  test.setTimeout(180_000);
  dist = mkdtempSync(join(tmpdir(), 'phone-rows-'));
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error']);
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', origin);
    const path = url.pathname;
    if (path === '/idp/authorize') {
      const back = new URLSearchParams({ code: 'c', state: url.searchParams.get('state') ?? '' });
      return void res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?${back}` }).end();
    }
    const art = /\/(poster|backdrop)$/.exec(path);
    if (art) return picture(res, art[1] === 'backdrop');
    if (path.startsWith('/api/') || path.startsWith('/idp/')) {
      const body = answer(path, origin);
      res.writeHead(body === undefined ? 404 : 200, { 'content-type': 'application/json' });
      return void res.end(JSON.stringify(body ?? {}));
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

test.use({ serviceWorkers: 'block', isMobile: true, hasTouch: true });

/** Signs in, then opens the page. */
async function open(page: Page, path: string) {
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('oidc.user:')));
  await page.goto(`${origin}${path}`);
}

/** Across and down, how many px answer to this control: what a finger can hit. */
async function hitSize(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  return control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hits = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('a,button') === el;
    const count = (from: number, to: number, at: (v: number) => boolean) => {
      let n = 0;
      for (let v = Math.floor(from) - 12; v <= to + 12; v += 1) if (at(v + 0.5)) n += 1;
      return n;
    };
    return {
      across: count(r.left, r.right, (x) => hits(x, r.top + r.height / 2)),
      down: count(r.top, r.bottom, (y) => hits(r.left + r.width / 2, y)),
    };
  });
}

/** Every control on one line, whole within the window, 44 px or more, its icon whole. */
async function oneLine(page: Page, row: Locator, names: (string | RegExp)[]) {
  await expect(row.getByRole('button', { name: 'mark again' })).toBeVisible();
  const controls = row.locator('a, button');
  await expect(controls).toHaveCount(names.length);
  const tops: number[] = [];
  for (const [i, name] of names.entries()) {
    const control = controls.nth(i);
    await expect(control).toHaveAccessibleName(name);
    const size = await hitSize(control);
    expect(size.across, `${name} across`).toBeGreaterThanOrEqual(44);
    expect(size.down, `${name} down`).toBeGreaterThanOrEqual(44);
    const box = await control.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const icon = el.querySelector('svg')?.getBoundingClientRect();
      return {
        top: r.top + window.scrollY,
        left: r.left,
        right: r.right,
        icon: !icon || (icon.width >= 16 && icon.left >= r.left && icon.right <= r.right),
      };
    });
    expect(box.icon, `${name} icon`).toBe(true);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(page.viewportSize()!.width);
    // Within the row itself, not out into the page's margin.
    const rowRight = await row.evaluate((el) => el.getBoundingClientRect().right);
    expect(box.right, `${name} in the row`).toBeLessThanOrEqual(rowRight + 0.5);
    tops.push(Math.round(box.top));
  }
  expect(new Set(tops).size, `lines: ${tops}`).toBe(1);
}

/** A label of a control: shown whole beside its icon, or not at all. */
async function labelWholeOrGone(control: Locator) {
  return control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const s = el.querySelector('span:not(.sr-only)')!.getBoundingClientRect();
    if (s.top >= r.bottom - 1) return 'gone';
    return s.left >= r.left && s.right <= r.right ? 'whole' : 'cut';
  });
}

for (const width of WIDTHS) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('the history: a show’s name on one line, no word broken, the number whole', async ({ page }) => {
      await open(page, '/me/history');
      for (const [show, code, fits] of [
        [SHOWS.s1, 'S01E02', true],
        [LONG_SHOW, 'S12E102', false],
      ] as const) {
        const row = page.getByRole('listitem').filter({ hasText: show });
        const name = row.getByText(show, { exact: true });
        await expect(name).toBeVisible();
        const drawn = await name.evaluate((el) => {
          const text = el.firstChild!;
          const lineOf = (from: number, to: number) => {
            const range = document.createRange();
            range.setStart(text, from);
            range.setEnd(text, to);
            return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
          };
          const words = [...text.textContent!.matchAll(/\S+/g)];
          return {
            // A word cut by the ellipsis has a second rectangle on the same
            // line, so lines are told apart by their top.
            broken: words.filter((w) => lineOf(w.index!, w.index! + w[0].length) !== 1).map((w) => w[0]),
            lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
            cut: el.scrollWidth > el.clientWidth,
            ellipsis: getComputedStyle(el).textOverflow,
          };
        });
        expect.soft(drawn.broken, show).toEqual([]);
        expect.soft(drawn.lines, show).toBe(1);
        expect.soft(drawn.cut, `${show} cut`).toBe(!fits);
        if (!fits) expect(drawn.ellipsis).toBe('ellipsis');

        const number = await row.getByText(code, { exact: true }).evaluate((el) => {
          const r = el.getBoundingClientRect();
          const line = el.parentElement!.getBoundingClientRect();
          return { rects: el.getClientRects().length, whole: r.left >= line.left && r.right <= line.right + 0.5 };
        });
        expect.soft(number, code).toEqual({ rects: 1, whole: true });
        for (const name of ['change day', 'delete']) {
          const size = await hitSize(row.getByRole('button', { name }));
          expect(Math.min(size.across, size.down), name).toBeGreaterThanOrEqual(44);
        }
      }
    });

    test('a watched film’s buttons stand on one line', async ({ page }) => {
      await open(page, '/i/m1');
      const row = page.locator('div.flex', { has: page.getByRole('button', { name: 'like' }) }).last();
      await oneLine(page, row, ['play', 'add to Watchlist', 'choose lists', 'watched', 'mark again', 'like']);
      expect(await labelWholeOrGone(row.getByRole('button', { name: 'play' }))).toBe('whole');
    });

    test('a watched film’s buttons stand on one line, a trailer too', async ({ page }) => {
      await open(page, '/i/m2');
      const row = page.locator('div.flex', { has: page.getByRole('button', { name: 'like' }) }).last();
      await oneLine(page, row, ['play', 'trailer', 'add to Watchlist', 'choose lists', 'watched', 'mark again', 'like']);
      expect(await labelWholeOrGone(row.getByRole('button', { name: 'play' }))).not.toBe('cut');
      // From 390 px the word play still has its room.
      if (width >= 390) expect(await labelWholeOrGone(row.getByRole('button', { name: 'play' }))).toBe('whole');
      expect(await labelWholeOrGone(row.getByRole('link', { name: 'trailer' }))).not.toBe('cut');
    });

    test('a watched series’ and its episodes’ buttons stand on one line', async ({ page }) => {
      await open(page, '/i/s1');
      const row = page.locator('div.flex', { has: page.getByRole('button', { name: 'like' }) }).last();
      await oneLine(page, row, ['play S12E09', 'add to Watchlist', 'choose lists', 'watched', 'mark again', 'like']);
      expect(await labelWholeOrGone(row.getByRole('button', { name: 'play S12E09' }))).not.toBe('cut');

      for (const code of ['S12E09', 'S12E102']) {
        const actions = page.getByRole('group', { name: `${code} The Harbour Master` });
        await oneLine(page, actions, ['watched', 'mark again', 'add to Watchlist', 'choose lists']);
        const number = await page.getByText(code, { exact: true }).evaluate((el) => el.getClientRects().length);
        expect(number).toBe(1);
      }
    });

    for (const [where, path] of [
      ['the grid', '/movies'],
      ['a row', '/i/m1'],
    ]) {
      test(`${where}: a poster’s name takes up to two lines, the cards as high as each other`, async ({ page }) => {
        await open(page, path);
        const cards = [];
        for (const title of [SHORT, LONG_FILM]) {
          const name = page.getByRole('heading', { name: title, exact: true }).first();
          await name.scrollIntoViewIfNeeded();
          const drawn = await name.evaluate((el) => {
            const caption = el.closest('.relative')!.getBoundingClientRect();
            const style = getComputedStyle(el);
            const range = document.createRange();
            range.selectNodeContents(el);
            const r = el.getBoundingClientRect();
            // The lines the words would take, those cut away too.
            const tops = new Set([...range.getClientRects()].map((x) => Math.round(x.top)));
            return {
              lines: Math.min(tops.size, Math.round(r.height / parseFloat(style.lineHeight))),
              cut: el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth,
              clamp: style.getPropertyValue('-webkit-line-clamp'),
              whole: r.width / caption.width,
              card: el.closest('.group\\/card')!.getBoundingClientRect().height,
              bottom: r.bottom,
            };
          });
          const long = title === LONG_FILM;
          expect.soft(drawn.cut, `${title} cut`).toBe(long);
          if (long) expect.soft([drawn.lines, drawn.clamp], title).toEqual([2, '2']);
          // The card's width, but for its padding.
          expect.soft(drawn.whole, `${title} width`).toBeGreaterThan(0.8);

          const menu = page.getByRole('button', { name: `More for ${title}` }).first();
          const size = await hitSize(menu);
          expect.soft(Math.min(size.across, size.down), `${title} menu`).toBeGreaterThanOrEqual(44);
          // Under the name, on the year's line, clear of the rating's figures.
          const card = page.locator('.group\\/card', { has: menu }).first();
          const box = (await menu.boundingBox())!;
          const dots = (await menu.locator('svg').boundingBox())!;
          const year = (await card.getByText('2017', { exact: true }).boundingBox())!;
          const rating = (await card.getByText('8.1', { exact: true }).boundingBox())!;
          const nameBox = (await name.boundingBox())!;
          expect.soft(box.y, `${title} menu under the name`).toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 4);
          expect.soft(Math.abs(dots.y + dots.height / 2 - (year.y + year.height / 2)), `${title} menu by the year`).toBeLessThanOrEqual(2);
          // The dots are the middle of their 16 px icon.
          expect.soft(rating.x + rating.width, `${title} rating clear of the dots`).toBeLessThan(dots.x + dots.width / 2 - 3);
          cards.push(drawn.card);
        }
        expect(cards[0]).toBe(cards[1]);
      });
    }

    test('the poster covers neither back nor home', async ({ page }) => {
      await open(page, '/i/m1');
      const poster = page.getByRole('img', { name: 'Glass Orchard' });
      await expect(poster).toBeVisible();
      const top = (await poster.boundingBox())!.y;
      for (const name of ['back', 'Home']) {
        const button = page.getByRole('button', { name, exact: true });
        const box = (await button.boundingBox())!;
        expect(box.y + box.height, name).toBeLessThanOrEqual(top);
      }
    });
  });
}
