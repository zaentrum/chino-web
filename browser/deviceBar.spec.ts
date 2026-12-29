// The bar of what plays elsewhere in Chromium (spec/chino/casting.md 14.7.2;
// 14.C18), against the invented server of devicesStand.ts: over ten ways to
// another page, each a page load of its own, no frame of the app is drawn
// without it and it keeps its place; a page's last row ends above it; its
// list opens and closes by keys and by a click beside it.
import { expect, test, type Page } from '@playwright/test';
import { TV, devicesStand, standInVideo } from './devicesStand';

const stand = devicesStand();

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await stand.start();
});
test.afterAll(() => stand.stop());

const playingTV = {
  ...TV,
  playing: {
    itemId: 'title-1',
    title: 'Pioneer One',
    code: 'S01E03',
    state: 'playing',
    positionSec: 600,
    ageMs: 0,
    durationSec: 2400,
    rate: 1,
    startedAt: '2026-11-15T18:42:00Z',
  },
};

/** Every frame of the app: where the bar stands in it, or "none". */
function watchFrames() {
  const seen: string[] = [];
  (window as unknown as { frames_: string[] }).frames_ = seen;
  const look = () => {
    if (document.querySelector('#root > div.h-full')) {
      const at = document.querySelector('.chino-device-bar')?.getBoundingClientRect();
      // A page with the phone's tabs under it, and one without, place it apart.
      const tabs = document.querySelector('.chino-bottom-bar')?.getClientRects().length ? 'over tabs' : 'at the foot';
      seen.push(at ? `${tabs}: ${Math.round(at.y)} ${Math.round(at.height)}` : 'none');
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

test.beforeEach(async ({ context }) => {
  stand.reset();
  stand.devices = [playingTV];
  await context.addInitScript(standInVideo);
  await context.addInitScript(watchFrames);
});
test.afterEach(() => {
  for (const c of stand.live()) c.res.end();
});

const bar = (page: Page) => page.locator('.chino-device-bar');
const frames = (page: Page) => page.evaluate(() => (window as unknown as { frames_: string[] }).frames_);

for (const size of [
  { width: 1280, height: 800 },
  { width: 360, height: 780 },
]) {
  test(`${size.width} wide: ten ways to another page, and never a frame without the bar`, async ({ page }) => {
    await page.setViewportSize(size);
    const origin = `http://127.0.0.1:${stand.port}`;
    await page.goto(`${origin}/settings`);
    await expect(bar(page)).toContainText('playing on Living Room TV');
    // From now on the server says hello late: the next pages can't have the
    // bar from it in their first frames.
    stand.helloMs = 1_500;
    const places = new Set<string>();
    const paths = ['/', '/movies', '/shows', '/watchlist', '/settings', '/i/title-1', '/me', '/me/history', '/search?q=one', '/'];
    for (const path of paths) {
      await page.goto(`${origin}${path}`);
      await expect(bar(page)).toContainText('playing on Living Room TV');
      await page.waitForTimeout(200);
      const seen = await frames(page);
      expect(seen.length, path).toBeGreaterThan(0);
      expect(seen.filter((f) => f === 'none'), path).toEqual([]);
      // Nothing moves it while the page stands.
      expect([...new Set(seen)], path).toHaveLength(1);
      places.add(seen[0]);
    }
    // And from page to page it has one place: over the tabs, or at the foot.
    const kinds = [...places].map((place) => place.split(':')[0]);
    expect(kinds, [...places].join(' | ')).toHaveLength(new Set(kinds).size);
  });
}

test('zap and the player have none, and the page after them has it again', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const origin = `http://127.0.0.1:${stand.port}`;
  await page.goto(`${origin}/settings`);
  await expect(bar(page)).toBeVisible();
  await page.goto(`${origin}/zap`);
  await expect(page.locator('#root > div.h-full')).toBeAttached();
  await page.waitForTimeout(1_000);
  await expect(bar(page)).toHaveCount(0);
  await page.goto(`${origin}/player/title-1`);
  await expect(page.locator('video')).toHaveCount(1);
  await expect(bar(page)).toHaveCount(0);
  await page.goto(`${origin}/movies`);
  await expect(bar(page)).toBeVisible();
});

for (const size of [
  { width: 1280, height: 420 },
  { width: 360, height: 640 },
]) {
  test(`${size.width} wide: the page's last row ends above the bar`, async ({ page }) => {
    await page.setViewportSize(size);
    // A first sign-in ends on home; signed in, the address opens its page.
    await page.goto(`http://127.0.0.1:${stand.port}/settings`);
    await expect(bar(page)).toBeVisible();
    await page.goto(`http://127.0.0.1:${stand.port}/settings`);
    await expect(page.getByRole('heading', { name: 'about' })).toBeVisible();
    await expect(bar(page)).toBeVisible();
    const last = await page.evaluate(() => {
      const main = document.querySelector('main')!;
      main.scrollTop = main.scrollHeight;
      const rows = [...main.querySelectorAll('button, a, input, select, p, span')].filter((e) => e.getClientRects().length);
      return Math.max(...rows.map((e) => e.getBoundingClientRect().bottom));
    });
    const top = (await bar(page).boundingBox())!.y;
    expect(last).toBeLessThanOrEqual(top);
  });
}

test('a press held while the bar turns to another device asks neither; the next asks the one shown', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/ask')) asked.push(new URL(r.url()).pathname);
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`http://127.0.0.1:${stand.port}/settings`);
  await expect(bar(page)).toContainText('playing on Living Room TV');
  const button = bar(page).getByRole('button', { name: 'pause' });
  await button.hover();
  await page.mouse.down();
  stand.say(stand.live()[0], 'device', { ...playingTV, ref: 'd_bed', name: 'Bedroom TV', playing: { ...playingTV.playing, startedAt: '2026-11-15T19:00:00Z' } });
  await expect(bar(page)).toContainText('playing on Bedroom TV');
  await page.mouse.up();
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
  await button.click();
  await expect.poll(() => asked).toEqual(['/api/v1/me/devices/d_bed/ask']);
});

test('at 200 % text on a narrow window the bar keeps room for its words, and the list cuts no name', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`http://127.0.0.1:${stand.port}/settings`);
  await expect(bar(page)).toContainText('playing on Living Room TV');
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  const line = (await bar(page).getByText('playing on Living Room TV').boundingBox())!;
  expect(line.width).toBeGreaterThan(200);
  await bar(page).getByRole('button', { name: 'devices' }).click();
  const name = page.getByRole('dialog', { name: 'devices' }).getByText('Living Room TV', { exact: true });
  expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test.describe('the list and the banner, which are not in the first load', () => {
  // A service worker would answer for the files the test takes away.
  test.use({ serviceWorkers: 'block' });

  test('they are fetched as the bar stands; where that fails the page stays, and the next press asks again', async ({ page }) => {
    const parts = /\/assets\/Device(List|Notice)-[^/]*\.js$/;
    let away = true;
    const asked: string[] = [];
    await page.route(parts, (route) => {
      asked.push(/Device(List|Notice)/.exec(route.request().url())![0]);
      return away ? route.abort() : route.continue();
    });
    await page.goto(`http://127.0.0.1:${stand.port}/settings`);
    await expect(bar(page)).toContainText('playing on Living Room TV');
    // Both, before anything is pressed.
    await expect.poll(() => [...new Set(asked)].sort()).toEqual(['DeviceList', 'DeviceNotice']);
    const open = bar(page).getByRole('button', { name: 'devices' });
    const list = page.getByRole('dialog', { name: 'devices' });
    await open.click();
    await page.waitForTimeout(500);
    await expect(list).toHaveCount(0);
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await expect(bar(page)).toBeVisible();
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
    away = false;
    await open.click();
    await expect(list).toBeVisible();
  });
});

test('the list opens over the bar and closes by Escape and by a click beside it, the focus back on its button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`http://127.0.0.1:${stand.port}/settings`);
  const open = bar(page).getByRole('button', { name: 'devices' });
  const list = page.getByRole('dialog', { name: 'devices' });
  await open.click();
  await expect(list).toBeFocused();
  const panel = (await list.boundingBox())!;
  expect(panel.y + panel.height).toBeLessThanOrEqual((await bar(page).boundingBox())!.y);
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await page.mouse.click(100, 100);
  await expect(list).toHaveCount(0);
  await expect(open).toBeFocused();
});
