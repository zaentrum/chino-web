// The full controls of another device in Chromium (spec/chino/casting.md
// 14.7.4; 14.C20), against the invented server of devicesStand.ts: they open
// and close by mouse, by keys and by the browser's back and leave nothing
// behind; presses go one after the other; a drag asks once; the player's keys;
// two tabs; and what is drawn stands where the figures have it and never runs
// off a narrow screen.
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
  can: ['play', 'pause', 'seek', 'back', 'forward', 'skip', 'next', 'previous', 'audio', 'subtitles', 'volume', 'stop'],
  playing: {
    itemId: 'title-1',
    title: 'Pioneer One',
    code: 'S01E02',
    state: 'paused',
    positionSec: 1043,
    ageMs: 0,
    durationSec: 2483,
    rate: 1,
    audio: 'a0',
    subtitle: null,
    volume: 80,
    muted: false,
    part: null,
    startedAt: '2026-11-15T18:42:00Z',
  },
};

/** An episode in the middle of three, with two audio tracks and subtitles. */
function episode(path: string): unknown {
  if (/^\/api\/v1\/items\/[^/]+$/.test(path)) return { type: 'episode', title: 'Alone in the Night', parent_id: 'series-1' };
  if (path.endsWith('/segments')) return { segments: [{ kind: 'intro', start_ms: 60_000, end_ms: 150_000 }] };
  if (path === '/api/v1/series/series-1/episodes') {
    return { seasons: [{ season: 1, episodes: ['title-0', 'title-1', 'title-2'].map((id, i) => ({ id, episode_number: i + 1, title: id === 'title-1' ? 'Alone in the Night' : id })) }] };
  }
  if (path.endsWith('/play/info')) {
    return {
      mode: 'packaged',
      audio_tracks: [
        { index: 0, codec: 'aac', language: 'eng', channels: 2, rendition: 'a0' },
        { index: 1, codec: 'aac', language: 'ger', channels: 2, rendition: 'a1' },
      ],
      subtitle_tracks: [
        { index: 4, codec: 'subrip', language: 'eng' },
        { index: 5, codec: 'subrip', language: 'ger' },
      ],
    };
  }
  if (path.endsWith('/subtitles')) return { subtitles: [] };
  return undefined;
}

test.beforeEach(async ({ context }) => {
  stand.reset();
  stand.devices = [playingTV];
  stand.answer = episode;
  await context.addInitScript(standInVideo);
});
test.afterEach(() => {
  for (const c of stand.live()) c.res.end();
});

const bar = (page: Page) => page.locator('.chino-device-bar');
const controls = (page: Page) => page.locator('.chino-controls');
const opener = (page: Page) => bar(page).locator('.chino-device-open');
const button = (page: Page, name: string) => controls(page).getByRole('button', { name, exact: true });

async function home(page: Page, size = { width: 1280, height: 800 }) {
  await page.setViewportSize(size);
  // The first visit signs in, which ends on the app's home: the second is at
  // the page's own address.
  for (let visit = 0; visit < 2; visit++) {
    await page.goto(`http://127.0.0.1:${stand.port}/settings`);
    await expect(bar(page)).toContainText('paused on Living Room TV');
  }
  expect(new URL(page.url()).pathname).toBe('/settings');
}
async function open(page: Page, size?: { width: number; height: number }) {
  await home(page, size);
  await opener(page).click();
  await expect(controls(page)).toBeVisible();
  await expect(controls(page)).toContainText('S01E02 · Alone in the Night');
}

/** The server's word of a device, said again until the page shows it: the bar
 *  draws what it remembers while its connection is still on the way. */
const says = (device: unknown, shown: () => Promise<void>) =>
  expect(async () => {
    for (const c of stand.live()) stand.say(c, 'device', device);
    await shown();
  }).toPass();

/** What the controls leave on the page. */
const left = (page: Page) =>
  page.evaluate(() => ({
    dialogs: document.querySelectorAll('.chino-controls').length,
    inert: document.querySelectorAll('[inert]').length,
    overflow: document.documentElement.style.overflow,
    path: window.location.pathname,
  }));

test('ten times opened and closed by mouse, by keys and by back: nothing is left behind', async ({ page }) => {
  await home(page);
  const length = await page.evaluate(() => window.history.length);
  const ways: [() => Promise<void>, () => Promise<void>][] = [
    [() => opener(page).click(), () => button(page, 'close').click()],
    [
      async () => {
        await opener(page).focus();
        await page.keyboard.press('Enter');
      },
      () => page.keyboard.press('Escape'),
    ],
    [
      () => opener(page).click(),
      async () => {
        await page.goBack();
      },
    ],
  ];
  for (let i = 0; i < 10; i++) {
    for (const [show, hide] of ways) {
      await show();
      await expect(controls(page)).toBeVisible();
      await expect(controls(page)).toBeFocused();
      await hide();
      await expect(controls(page)).toHaveCount(0);
      await expect(opener(page)).toBeFocused();
    }
  }
  expect(await left(page)).toEqual({ dialogs: 0, inert: 0, overflow: '', path: '/settings' });
  expect(await page.evaluate(() => window.history.length)).toBeLessThanOrEqual(length + 1);
  // Forward shows none, and the page stands.
  await page.goForward().catch(() => null);
  await page.waitForTimeout(500);
  await expect(controls(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'about' })).toBeVisible();
});

test('14.C20: after a reload with them open, one back leaves the page, and the bar opens them again', async ({ page }) => {
  await home(page);
  // A step of the person's own behind the page with the bar.
  for (const path of ['/me', '/settings']) await page.goto(`http://127.0.0.1:${stand.port}${path}`);
  await expect(bar(page)).toContainText('paused on Living Room TV');
  const onTheirStep = () => page.evaluate(() => (window.history.state as Record<string, unknown> | null)?.['chino:controls'] === true);
  await opener(page).click();
  await expect(controls(page)).toBeVisible();
  await page.reload();
  await expect(bar(page)).toContainText('paused on Living Room TV');
  await expect.poll(onTheirStep).toBe(false);
  await expect(controls(page)).toHaveCount(0);
  await opener(page).click();
  await expect(controls(page)).toBeVisible();
  await page.reload();
  await expect(bar(page)).toContainText('paused on Living Room TV');
  await expect.poll(onTheirStep).toBe(false);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/me');
});

test('the page behind is not reached by the keyboard and does not scroll', async ({ page }) => {
  await open(page);
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.chino-controls'))).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden');
});

test('ten quick presses on forward are ten asks, each after the answer to the one before', async ({ page }) => {
  await open(page);
  const times: number[] = [];
  stand.asked = () => {
    times.push(Date.now());
    return { ms: 100, body: { state: 'paused', positionSec: 1043 + 10 * times.length } };
  };
  for (let i = 0; i < 10; i++) await button(page, 'forward 10 seconds').click();
  await expect.poll(() => stand.asks.length, { timeout: 10_000 }).toBe(10);
  await page.waitForTimeout(500);
  expect(stand.asks).toHaveLength(10);
  expect(stand.asks.every((a) => a.ref === 'd_tv' && a.body.do === 'forward' && a.body.by === 'd_me')).toBe(true);
  for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(90);
});

test('a drag on the seek bar asks once, as it ends, and the handle stays until the answer', async ({ page }) => {
  await open(page);
  stand.asked = (body) => ({ ms: 1_000, body: { state: 'paused', positionSec: body.positionSec } });
  const seek = controls(page).getByRole('slider', { name: 'position' });
  const box = (await seek.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.42, y);
  await page.mouse.down();
  for (const x of [0.5, 0.6, 0.7, 0.75]) await page.mouse.move(box.x + box.width * x, y, { steps: 4 });
  await page.waitForTimeout(200);
  expect(stand.asks).toHaveLength(0);
  await page.mouse.up();
  await expect.poll(() => stand.asks.length).toBe(1);
  const to = stand.asks[0].body.positionSec as number;
  expect(to).toBeGreaterThan(1800);
  expect(to).toBeLessThan(1900);
  expect(Number(await seek.inputValue())).toBe(to);
  await page.waitForTimeout(1_200);
  expect(Number(await seek.inputValue())).toBe(to);
  expect(stand.asks).toHaveLength(1);
});

test('14.C20: a drag that ends where it began asks nothing, and the handle goes on with the device', async ({ page }) => {
  const short = (positionSec: number) => ({ ...playingTV, playing: { ...playingTV.playing, positionSec, durationSec: 120 } });
  stand.devices = [short(60)];
  await open(page);
  const seek = controls(page).getByRole('slider', { name: 'position' });
  const value = async () => Number(await seek.inputValue());
  await seek.hover();
  const box = (await seek.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // Let go on the bar, and below it.
  for (const [off, then] of [
    [0, 100],
    [60, 20],
  ]) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100, y, { steps: 5 });
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.move(x, y + off);
    await page.mouse.up();
    await page.waitForTimeout(300);
    await says(short(then), () => expect.poll(value, { timeout: 500 }).toBe(then));
    await expect(controls(page).locator('.cc-time').first()).toHaveText(then === 100 ? '1:40' : '0:20');
    await says(short(60), () => expect.poll(value, { timeout: 500 }).toBe(60));
  }
  expect(stand.asks).toHaveLength(0);
});

test('14.C20: a drag begun on an extra asks nothing where it ends as the film of the same id plays', async ({ page }) => {
  const short = (more: object) => ({ ...playingTV, playing: { ...playingTV.playing, positionSec: 60, durationSec: 120, ...more } });
  stand.devices = [short({ extraId: 'extra-1', code: null })];
  await home(page);
  await opener(page).click();
  const seek = controls(page).getByRole('slider', { name: 'position' });
  const value = async () => Number(await seek.inputValue());
  await seek.hover();
  const box = (await seek.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, y, { steps: 5 });
  await expect.poll(value).toBeGreaterThan(60);
  await says(short({ durationSec: 7200, positionSec: 3600 }), () => expect(seek).toHaveAttribute('max', '7200', { timeout: 500 }));
  await page.mouse.move(box.x + box.width * 0.71, y);
  await page.mouse.up();
  await expect.poll(value).toBe(3600);
  expect(stand.asks).toHaveLength(0);
});

test('a drag of the volume asks two levels a second at most, and the last one', async ({ page }) => {
  await open(page);
  const times: number[] = [];
  stand.asked = () => {
    times.push(Date.now());
    return {};
  };
  const level = controls(page).getByRole('slider', { name: 'volume' });
  const box = (await level.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.8, y);
  await page.mouse.down();
  for (let i = 0; i < 14; i++) {
    await page.mouse.move(box.x + box.width * (0.8 - i * 0.05), y);
    await page.waitForTimeout(100);
  }
  await page.mouse.up();
  await page.waitForTimeout(1_000);
  const asked = Number(await level.inputValue());
  expect(stand.asks.at(-1)!.body).toMatchObject({ do: 'volume', level: asked });
  expect(stand.asks.length).toBeLessThanOrEqual(5);
  for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(450);
});

test("the player's keys", async ({ page }) => {
  await open(page);
  const asked = () => stand.asks.map((a) => a.body.do);
  await page.keyboard.press(' ');
  await expect.poll(asked).toEqual(['play']);
  await page.keyboard.press('ArrowRight');
  await expect.poll(asked).toEqual(['play', 'forward']);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(asked).toEqual(['play', 'forward', 'back']);
  await page.keyboard.press('m');
  await expect.poll(asked).toEqual(['play', 'forward', 'back', 'volume']);
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => stand.asks.at(-1)!.body).toMatchObject({ do: 'volume', level: 90 });
  // A focused button keeps its own space: one ask, its own.
  await page.waitForTimeout(600);
  const before = stand.asks.length;
  await button(page, 'stop').focus();
  await page.keyboard.press(' ');
  await page.waitForTimeout(500);
  expect(asked().slice(before)).toEqual(['stop']);
});

/** Enter held down on what has the focus. */
async function holdEnter(page: Page, repeats = 8) {
  await page.keyboard.down('Enter');
  for (let i = 0; i < repeats; i++) {
    await page.waitForTimeout(100);
    await page.keyboard.down('Enter');
  }
  await page.keyboard.up('Enter');
  await page.waitForTimeout(300);
}

test('14.C20: Enter held on pause, next episode or stop asks once; on forward it goes on', async ({ page }) => {
  await open(page);
  stand.asked = () => ({ ms: 40, body: { state: 'paused', positionSec: 1043 } });
  for (const name of ['play', 'next episode', 'stop']) {
    stand.asks.length = 0;
    await button(page, name).focus();
    await holdEnter(page);
    expect(stand.asks, name).toHaveLength(1);
  }
  stand.asks.length = 0;
  await button(page, 'forward 10 seconds').focus();
  await holdEnter(page);
  expect(stand.asks.length).toBeGreaterThan(2);
});

test('14.C20: Enter held on close does not open them again', async ({ page }) => {
  await open(page);
  await button(page, 'close').focus();
  await holdEnter(page, 6);
  await expect(controls(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
});

test('two tabs: each has its controls, and each asks', async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 800 });
  await other.goto(`http://127.0.0.1:${stand.port}/settings`);
  await expect(bar(other)).toContainText('paused on Living Room TV');
  await opener(other).click();
  await expect(controls(other)).toBeVisible();
  await button(other, 'play').click();
  await expect.poll(() => stand.asks.length).toBe(1);
  expect(stand.asks[0].body).toMatchObject({ do: 'play', by: 'd_me' });
  for (const c of stand.live()) stand.say(c, 'device', { ...playingTV, playing: { ...playingTV.playing, state: 'playing' } });
  await expect(controls(other)).toContainText('playing on Living Room TV');
  await expect(controls(page)).toContainText('playing on Living Room TV');
  await button(page, 'pause').click();
  await expect.poll(() => stand.asks.length).toBe(2);
  await button(other, 'close').click();
  await expect(controls(other)).toHaveCount(0);
  await expect(controls(page)).toBeVisible();
  await other.close();
});

/** Elements of the controls that reach past the window's sides, or past their
 *  own box with their text. */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.chino-controls *')) {
      if (!el.getClientRects().length || el.closest('svg, .cc-panel-list')) continue;
      const r = el.getBoundingClientRect();
      // The thumbs' inputs answer on more than they draw.
      if (el.matches('input')) continue;
      if (r.right > window.innerWidth + 0.5 || r.left < -0.5) out.push(`${el.className} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return out;
  });

test('on a computer they stand where figure 14.17 has them', async ({ page }) => {
  await open(page);
  const box = async (selector: string) => (await controls(page).locator(selector).boundingBox())!;
  const poster = await box('.cc-poster');
  expect([poster.x, poster.y, poster.width, poster.height].map(Math.round)).toEqual([200, 160, 320, 480]);
  const rest = await box('.cc-rest');
  expect([rest.x, rest.width].map(Math.round)).toEqual([600, 480]);
  expect(Math.round((await box('.cc-title')).y)).toBe(226);
  const toggle = await box('.cc-toggle');
  expect([toggle.width, toggle.height].map(Math.round)).toEqual([64, 64]);
  expect(Math.round(toggle.x + toggle.width / 2)).toBe(840);
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 780, height: 360 },
  { width: 360, height: 780 },
]) {
  for (const text of [100, 200]) {
    test(`${size.width} × ${size.height}, text at ${text} %: nothing runs off the screen, and every button is reached`, async ({ page }) => {
      await open(page, size);
      if (text !== 100) await page.addStyleTag({ content: `html { font-size: ${text}% }` });
      expect(await overflowing(page)).toEqual([]);
      // The buttons keep their size.
      const toggle = (await controls(page).locator('.cc-toggle').boundingBox())!;
      expect(Math.round(toggle.width)).toBe(64);
      for (const name of ['close', 'devices', 'play', 'stop', 'audio and subtitles']) {
        await button(page, name).scrollIntoViewIfNeeded();
        await expect(button(page, name)).toBeInViewport({ ratio: 1 });
      }
      await button(page, 'audio and subtitles').click();
      const panel = controls(page).getByRole('dialog', { name: 'audio and subtitles' });
      await expect(panel).toBeInViewport();
      const p = (await panel.boundingBox())!;
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + p.width).toBeLessThanOrEqual(size.width);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + p.height).toBeLessThanOrEqual(size.height + 0.5);
    });
  }
}

test('right to left: the seek bar and the row of steps run as the player’s do', async ({ page }) => {
  await open(page, { width: 360, height: 780 });
  await page.evaluate(() => (document.documentElement.dir = 'rtl'));
  const x = async (name: string) => (await button(page, name).boundingBox())!.x;
  expect(await x('back 10 seconds')).toBeLessThan(await x('forward 10 seconds'));
  expect(await x('previous episode')).toBeLessThan(await x('next episode'));
  const times = controls(page).locator('.cc-time');
  expect((await times.first().boundingBox())!.x).toBeLessThan((await times.last().boundingBox())!.x);
  // The bar's own order is the language's: close at the right.
  expect(await x('close')).toBeGreaterThan(await x('devices'));
  expect(await overflowing(page)).toEqual([]);
});
