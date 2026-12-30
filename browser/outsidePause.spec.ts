// A pause by a media key, a headset or the picture-in-picture window, in the
// built app in Chromium: only the element tells of it, as `video.pause()` from
// the page does here. Sign-in, chino-api and its devices are invented and the
// video element is stood in for (devicesStand.ts), with what is buffered ahead
// set by the test.
import { expect, test, type Page } from '@playwright/test';
import { devicesStand, standInVideo } from './devicesStand';

const stand = devicesStand();
const SECONDS = 5;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await stand.start();
});
test.afterAll(() => stand.stop());

const episode = (id: string, n: number) => ({ id, type: 'episode', parent_id: 'series-1', title: `Episode ${n}`, season_number: 1, episode_number: n, duration_ms: 600_000 });

test.beforeEach(async ({ context }) => {
  stand.reset();
  stand.answer = (path) => {
    if (path === '/api/v1/items/title-1') return episode('title-1', 1);
    if (path === '/api/v1/items/title-2') return episode('title-2', 2);
    if (path === '/api/v1/items/title-1/segments') return { segments: [{ kind: 'credits', start_ms: 500_000, end_ms: 600_000 }] };
    if (path === '/api/v1/series/series-1/next-episode') return { next: { id: 'title-2', title: 'Episode 2', season_number: 1, episode_number: 2 } };
    return undefined;
  };
  await context.addInitScript(standInVideo);
  await context.addInitScript((seconds) => {
    localStorage.setItem('chino:settings:v1', JSON.stringify({ binge: { countdownSec: seconds } }));
    // Seconds buffered ahead of the playhead.
    const w = window as unknown as { ahead: number };
    w.ahead = 30;
    Object.defineProperty(HTMLMediaElement.prototype, 'buffered', {
      configurable: true,
      get(this: HTMLMediaElement) {
        const end = this.currentTime + w.ahead;
        return { length: 1, start: () => 0, end: () => end };
      },
    });
  }, SECONDS);
});
test.afterEach(() => {
  for (const c of stand.live()) c.res.end();
});

/** A first episode that plays, moved into its credits: the card counts. */
async function inCredits(page: Page): Promise<void> {
  const origin = `http://127.0.0.1:${stand.port}`;
  // A first sign-in ends on home: signed in there, then the player.
  await page.goto(`${origin}/`);
  await expect(page.locator('#root > div.h-full')).toBeAttached();
  await page.goto(`${origin}/player/title-1`);
  await outside(page, 'play');
  await expect.poll(() => beat()).toBe('playing');
  await page.locator('video').evaluate((v: HTMLVideoElement) => {
    v.currentTime = 550;
    v.dispatchEvent(new Event('timeupdate'));
  });
  await expect(card(page)).toBeVisible();
}

/** As the browser does it for a media key: the element alone is told. */
const outside = (page: Page, act: 'play' | 'pause') => page.locator('video').evaluate((v: HTMLVideoElement, a) => void v[a](), act);
const beat = () => stand.beats.at(-1)?.state;
const card = (page: Page) => page.getByRole('button', { name: /^Play now \(\d+\)$/ });
const loader = (page: Page) => page.getByText('Reconnecting…');
/** Longer than the whole countdown. */
const longer = (page: Page) => page.waitForTimeout((SECONDS + 2) * 1_000);
const goesOn = (page: Page) => expect(page).toHaveURL(/\/player\/title-2/, { timeout: (SECONDS + 2) * 1_000 });

/** The page goes into the background, or is seen again. */
const visibility = (page: Page, state: 'hidden' | 'visible') => page.evaluate((s) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);

test('paused from outside: no loader, the countdown stands, the other devices hear paused; played from there it goes on', async ({ page }) => {
  await inCredits(page);
  await outside(page, 'pause');
  await expect.poll(() => beat()).toBe('paused');
  await expect(loader(page)).toHaveCount(0);
  const stood = await card(page).textContent();
  await longer(page);
  expect(page.url()).toMatch(/\/player\/title-1$/);
  await expect(card(page)).toHaveText(stood!);
  await expect(loader(page)).toHaveCount(0);
  await outside(page, 'play');
  await expect.poll(() => beat()).toBe('playing');
  await goesOn(page);
});

test("paused with the page's button and played from outside: a stream that stops then is waited for", async ({ page }) => {
  await inCredits(page);
  // The controls come up as the pointer moves.
  await page.mouse.move(200, 200);
  await page.getByTitle('Pause', { exact: true }).click();
  await expect.poll(() => beat()).toBe('paused');
  await outside(page, 'play');
  await expect.poll(() => beat()).toBe('playing');
  await page.evaluate(() => void ((window as unknown as { ahead: number }).ahead = 0));
  await outside(page, 'pause');
  await expect(loader(page)).toBeVisible();
  await expect.poll(() => beat()).toBe('loading');
});

test('with nothing buffered ahead the loader comes, as for a stream that stopped', async ({ page }) => {
  await inCredits(page);
  await page.evaluate(() => void ((window as unknown as { ahead: number }).ahead = 0));
  await outside(page, 'pause');
  await expect(loader(page)).toBeVisible();
  await expect.poll(() => beat()).toBe('loading');
  await goesOn(page);
});

test("the page's own pause stays one when the page is hidden right after, an outside pause before it or not", async ({ page }) => {
  await inCredits(page);
  await outside(page, 'pause');
  await expect.poll(() => beat()).toBe('paused');
  await outside(page, 'play');
  await expect.poll(() => beat()).toBe('playing');
  await page.mouse.move(200, 200);
  await page.getByTitle('Pause', { exact: true }).click();
  await expect.poll(() => beat()).toBe('paused');
  await visibility(page, 'hidden');
  await visibility(page, 'visible');
  await page.waitForTimeout(2_000);
  expect(beat()).toBe('paused');
  await expect(loader(page)).toHaveCount(0);
});

test('a pause just before the page is hidden is the browser\'s: waited for, as before', async ({ page }) => {
  await inCredits(page);
  await outside(page, 'pause');
  await expect.poll(() => beat()).toBe('paused');
  await visibility(page, 'hidden');
  await expect.poll(() => beat()).toBe('loading');
  await visibility(page, 'visible');
  await expect(loader(page)).toBeVisible();
});
