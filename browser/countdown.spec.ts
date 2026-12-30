// Pausing stops the countdown before the next episode (spec/chino/playback.md,
// 11.8.3), in the built app in Chromium: paused by another device and by the
// page's own button, and a title that ends while the card counts. Sign-in,
// chino-api and its devices are invented and the video element is stood in for
// (devicesStand.ts).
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
  await page.locator('video').evaluate((v: HTMLVideoElement) => v.play());
  await expect.poll(() => stand.beats.at(-1)?.state).toBe('playing');
  await expect.poll(() => stand.live().length).toBe(1);
  await page.locator('video').evaluate((v: HTMLVideoElement) => {
    v.currentTime = 550;
    v.dispatchEvent(new Event('timeupdate'));
  });
  await expect(card(page)).toBeVisible();
}

const card = (page: Page) => page.getByRole('button', { name: /^Play now \(\d+\)$/ });
/** Longer than the whole countdown. */
const longer = (page: Page) => page.waitForTimeout((SECONDS + 2) * 1_000);

let n = 0;
async function ask(act: 'play' | 'pause', state: string): Promise<void> {
  const id = `ask-${++n}`;
  stand.say(stand.live()[0], 'ask', { id, from: "Alex's phone", until: Date.now() + 3_000, do: act });
  await expect.poll(() => stand.answers.find((a) => a.id === id)?.body).toMatchObject({ done: true, state });
}

test('paused by another device the countdown stands, and goes on after play', async ({ page }) => {
  await inCredits(page);
  await ask('pause', 'paused');
  const stood = await card(page).textContent();
  await longer(page);
  expect(page.url()).toMatch(/\/player\/title-1$/);
  await expect(card(page)).toHaveText(stood!);
  await ask('play', 'playing');
  await expect(page).toHaveURL(/\/player\/title-2/, { timeout: (SECONDS + 2) * 1_000 });
});

test("paused by the page's own button the countdown stands, and goes on after play", async ({ page }) => {
  await inCredits(page);
  // The controls come up as the pointer moves.
  await page.mouse.move(200, 200);
  await page.getByTitle('Pause', { exact: true }).click();
  const stood = await card(page).textContent();
  await longer(page);
  expect(page.url()).toMatch(/\/player\/title-1$/);
  await expect(card(page)).toHaveText(stood!);
  await page.mouse.move(220, 220);
  await page.getByTitle('Play', { exact: true }).click();
  await expect(page).toHaveURL(/\/player\/title-2/, { timeout: (SECONDS + 2) * 1_000 });
});

test('a title that ends under the card goes on to the next episode', async ({ page }) => {
  await inCredits(page);
  // As a browser ends one: ended, and paused.
  await page.locator('video').evaluate((v: HTMLVideoElement) => {
    Object.defineProperty(v, 'ended', { configurable: true, get: () => true });
    v.pause();
  });
  await expect(page).toHaveURL(/\/player\/title-2/, { timeout: (SECONDS + 2) * 1_000 });
});
