// The tabs of one browser as one device (spec/portal/people.md, A person's own
// devices; 14.C14), in Chromium: one connection, an ask done once by the tab
// that plays, another tab taking over from one that closes, crashes or goes
// away, nothing kept for an account that left. Run on an address the browser
// takes for secure and on plain http, where it has no locks. The app is built
// as it ships; sign-in, chino-api and its devices are invented
// (devicesStand.ts), and the video element is stood in for.
import { expect, test, chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { devicesStand, standInVideo, tokenFor } from './devicesStand';

const stand = devicesStand();

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await stand.start();
});
test.afterAll(() => stand.stop());

/** The two addresses: one the browser takes for secure, and plain http at a
 *  home address, where the app signs in too (lib/plainHttp.ts). */
const ADDRESSES = [
  { name: 'secure context', host: '127.0.0.1', secure: true },
  { name: 'plain http', host: 'media.local', secure: false },
] as const;

for (const address of ADDRESSES) {
  test.describe(address.name, () => {
    let browser: Browser;
    let context: BrowserContext;
    let origin = '';

    test.beforeAll(async () => {
      browser = await chromium.launch({ args: ['--host-resolver-rules=MAP media.local 127.0.0.1', '--no-proxy-server'] });
      origin = `http://${address.host}:${stand.port}`;
    });
    test.afterAll(async () => browser?.close());

    test.beforeEach(async () => {
      stand.reset();
      context = await browser.newContext();
      await context.addInitScript(standInVideo);
    });
    test.afterEach(async () => {
      await context.close();
      for (const c of stand.live()) c.res.end();
    });

    const live = () => stand.live();

    async function tab(path: string): Promise<Page> {
      const page = await context.newPage();
      await page.goto(`${origin}${path}`);
      await expect(page.getByText('Signing you in…')).toHaveCount(0);
      return page;
    }

    /** A title that plays in a tab. */
    async function player(): Promise<Page> {
      // Its own beats only: another player's say nothing of this one.
      const before = stand.beats.length;
      const page = await tab('/player/title-1');
      await expect(page.locator('video')).toHaveCount(1);
      await page.locator('video').evaluate((v: HTMLVideoElement) => v.play());
      await expect.poll(() => stand.beats.slice(before).at(-1)?.state).toBe('playing');
      return page;
    }

    const paused = (page: Page) => page.locator('video').evaluate((v: HTMLVideoElement) => v.paused);
    const catalogs = (page: Page) => page.evaluate(() => (window as unknown as { catalogs: number }).catalogs);

    /** The page as behind others, or in front. */
    const show = (page: Page, state: 'visible' | 'hidden') =>
      page.evaluate((s) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state);

    let n = 0;
    /** Another device asks this browser. */
    function ask(act: string): string {
      const id = `ask-${++n}`;
      stand.say(live()[0], 'ask', { id, from: "Alex's phone", until: Date.now() + 3_000, do: act });
      return id;
    }
    const answered = (id: string) => stand.answers.filter((a) => a.id === id).map((a) => a.body);

    test('the address is what it says', async () => {
      const page = await tab('/settings');
      expect(await page.evaluate(() => [window.isSecureContext, 'locks' in navigator, 'BroadcastChannel' in window])).toEqual([
        address.secure,
        address.secure,
        true,
      ]);
      // And the app signs in there.
      await expect.poll(() => live().length).toBe(1);
    });

    test('three tabs with nothing playing: one connection, and each hears the catalog once', async () => {
      const tabs = [await tab('/settings')];
      await expect.poll(() => live().length).toBe(1);
      tabs.push(await tab('/settings'), await tab('/settings'));
      await tabs[0].waitForTimeout(1_000);
      expect(stand.connections).toHaveLength(1);
      stand.say(live()[0], 'catalog', {});
      for (const page of tabs) await expect.poll(() => catalogs(page)).toBe(1);
      await tabs[0].waitForTimeout(2_000);
      for (const page of tabs) expect(await catalogs(page)).toBe(1);
    });

    test('a title plays in one tab and another is in front: an ask is done once, by the player, which answers it', async () => {
      // The front tab holds the connection, the player's tab follows.
      const front = await tab('/settings');
      await expect.poll(() => live().length).toBe(1);
      const playing = await player();
      await show(playing, 'hidden');
      await front.bringToFront();
      await front.waitForTimeout(500);
      expect(stand.connections).toHaveLength(1);
      const id = ask('pause');
      await expect.poll(() => answered(id)).toEqual([{ done: true, state: 'paused', positionSec: 0 }]);
      expect(await paused(playing)).toBe(true);
      await front.waitForTimeout(500);
      expect(answered(id)).toHaveLength(1);
      // And with the player paused behind it, the next one still reaches it.
      const again = ask('play');
      await expect.poll(() => answered(again)).toEqual([{ done: true, state: 'playing', positionSec: 0 }]);
      await expect(playing.getByText("from Alex's phone").first()).toBeAttached();
      await expect(front.getByText("from Alex's phone")).toHaveCount(0);
    });

    test('two players, the later one paused by hand: asks go to it, the session the other devices show', async () => {
      // The first holds the connection and plays on.
      const first = await tab('/settings');
      await expect.poll(() => live().length).toBe(1);
      await first.goto(`${origin}/player/title-1`);
      await first.locator('video').evaluate((v: HTMLVideoElement) => v.play());
      await expect.poll(() => stand.beats.at(-1)?.state).toBe('playing');
      await expect.poll(() => live().length).toBe(1);
      const second = await player();
      const before = stand.beats.length;
      // By the player's own key: a pause of the bare element reads as a stall.
      await second.keyboard.press('Space');
      await expect.poll(() => stand.beats.slice(before).at(-1)?.state).toBe('paused');
      await first.bringToFront();
      await first.waitForTimeout(500);
      const pause = ask('pause');
      await expect.poll(() => answered(pause)).toEqual([{ done: true, state: 'paused', positionSec: 0 }]);
      expect(await paused(first)).toBe(false);
      const play = ask('play');
      await expect.poll(() => answered(play)).toEqual([{ done: true, state: 'playing', positionSec: 0 }]);
      expect(await paused(second)).toBe(false);
      await expect(second.getByText("from Alex's phone").first()).toBeAttached();
    });

    test('the tab with the connection closes while another plays: that one connects, and asks reach it again', async () => {
      const holder = await tab('/settings');
      await expect.poll(() => live().length).toBe(1);
      const playing = await player();
      await show(playing, 'hidden');
      const first = live()[0];
      await holder.close();
      await expect.poll(() => live().length === 1 && live()[0] !== first, { timeout: 3_000 }).toBe(true);
      const id = ask('pause');
      await expect.poll(() => answered(id)).toHaveLength(1);
      expect(await paused(playing)).toBe(true);
    });

    test('the tab with the connection goes to another page while another plays: the browser stays connected', async () => {
      const holder = await tab('/settings');
      await expect.poll(() => live().length).toBe(1);
      const playing = await player();
      await holder.goto(`${origin}/me`);
      await expect.poll(() => live().length).toBe(1);
      await holder.waitForTimeout(1_000);
      expect(live()).toHaveLength(1);
      const id = ask('pause');
      await expect.poll(() => answered(id)).toHaveLength(1);
      expect(await paused(playing)).toBe(true);
    });

    test('the tab with the connection crashes while another plays: that one connects, and asks reach it again', async () => {
      const holder = await tab('/settings');
      await expect.poll(() => live().length).toBe(1);
      const playing = await player();
      await show(playing, 'hidden');
      const first = live()[0];
      // It says nothing as it goes. The call gets no answer.
      const crash = await context.newCDPSession(holder);
      void crash.send('Page.crash').catch(() => {});
      await expect.poll(() => live().length === 1 && live()[0] !== first, { timeout: 12_000 }).toBe(true);
      const id = ask('pause');
      await expect.poll(() => answered(id)).toHaveLength(1);
      expect(await paused(playing)).toBe(true);
    });

    test('a tab behind others with nothing playing lets go after a minute, and is up to date again in front', async () => {
      const behind = await context.newPage();
      await behind.clock.install();
      await behind.goto(`${origin}/settings`);
      await expect.poll(() => live().length).toBe(1);
      await show(behind, 'hidden');
      await behind.clock.fastForward(61_000);
      await expect.poll(() => live().length).toBe(0);
      await show(behind, 'visible');
      await behind.clock.runFor(1_000);
      await expect.poll(() => live().length).toBe(1);
    });

    test('another account signs in in one tab: no tab keeps or does anything of the account before', async () => {
      const other = await tab('/settings');
      await expect.poll(() => live().length).toBe(1);
      const playing = await player();
      expect(live()[0].sub).toBe('robin');
      // The other account, as the browser keeps one sign-in for all its tabs.
      await other.evaluate(
        ([key, token]) => {
          const user = JSON.parse(localStorage.getItem(key)!) as Record<string, unknown>;
          localStorage.setItem(key, JSON.stringify({ ...user, access_token: token, id_token: token }));
        },
        [`oidc.user:${origin}/idp:chino`, tokenFor(origin, 'sam')] as const,
      );
      // As a sign-in's return does, the tab that signed in loads anew.
      await other.reload();
      // The other tab hears of it: it lets go, and takes no ask of either.
      await expect.poll(() => live().map((c) => c.sub), { timeout: 5_000 }).toEqual(['sam']);
      await playing.waitForTimeout(8_000);
      expect(live().map((c) => c.sub)).toEqual(['sam']);
      const id = ask('pause');
      await expect.poll(() => answered(id)).toEqual([{ done: false, reason: 'not_now' }]);
      expect(await paused(playing)).toBe(false);
      expect(stand.answers.filter((a) => a.sub === 'robin')).toHaveLength(0);
    });
  });
}

test('14.C14: at 200 % text on a narrow window who asked stands inside it', async ({ page }) => {
  stand.reset();
  await page.context().addInitScript(standInVideo);
  await page.setViewportSize({ width: 360, height: 740 });
  const origin = `http://127.0.0.1:${stand.port}`;
  // A first sign-in ends on home: signed in there, then the player.
  await page.goto(`${origin}/`);
  await expect(page.locator('#root > div.h-full')).toBeAttached();
  await page.goto(`${origin}/player/title-1`);
  await page.locator('video').evaluate((v: HTMLVideoElement) => v.play());
  await expect.poll(() => stand.beats.at(-1)?.state).toBe('playing');
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  await expect.poll(() => stand.live().length).toBe(1);
  stand.say(stand.live()[0], 'ask', { id: 'large', from: "Alex's phone", until: Date.now() + 3_000, do: 'pause' });
  const line = page.locator('[data-chrome-zone] div[aria-hidden]', { hasText: "from Alex's phone" });
  await expect(line).toBeVisible();
  const box = (await line.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.width).toBeGreaterThan(200);
  for (const c of stand.live()) c.res.end();
});
