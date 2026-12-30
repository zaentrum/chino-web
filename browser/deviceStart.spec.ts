// A title that another of the person's devices starts here (spec/chino/casting.md
// 14.7.6 and 14.7.7; 14.C24), in Chromium: two browsers of one account, the
// title there, back and there again, and every way it can fail. At no time do
// both play. The app is built as it ships; sign-in, chino-api and its devices
// are invented (devicesStand.ts), and the video element is stood in for.
import { expect, test, chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { devicesStand, standInVideo, type Connection, type Logged } from './devicesStand';

const stand = devicesStand();

test.describe.configure({ mode: 'serial' });

let browser: Browser;
let origin = '';
let contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await stand.start();
  browser = await chromium.launch();
  origin = `http://127.0.0.1:${stand.port}`;
});
test.afterAll(async () => {
  await browser?.close();
  stand.stop();
});
test.beforeEach(() => {
  stand.reset();
  stand.features = { devices: true, device_moves: true };
});
test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close();
  for (const c of stand.live()) c.res.end();
});

/** Notes, every few milliseconds, whether a title plays on the page. */
function notePlaying() {
  const log: [number, boolean][] = [];
  (window as unknown as { playingLog: typeof log }).playingLog = log;
  setInterval(() => log.push([Date.now(), [...document.querySelectorAll('video')].some((v) => !v.paused)]), 10);
}

interface Device {
  page: Page;
  context: BrowserContext;
  connection: () => Connection;
}

/** A browser of its own, on the home page, connected. */
async function device(init?: () => void): Promise<Device> {
  const context = await browser.newContext();
  contexts.push(context);
  await context.addInitScript(standInVideo);
  await context.addInitScript(notePlaying);
  if (init) await context.addInitScript(init);
  const before = stand.live().length;
  const page = await context.newPage();
  await page.goto(`${origin}/`);
  await expect.poll(() => stand.live().length).toBe(before + 1);
  const id = stand.live()[before].id;
  return { page, context, connection: () => stand.live().find((c) => c.id === id)! };
}

/** The play session a device plays in now. */
const sessionOf = (d: Device) => stand.sessions().filter((s) => !s.over && s.device.endsWith(`/${d.connection().id}`)).at(-1)?.id;

/** Another device starts a title on `d`; what `d` answers. */
async function start(d: Device, ask: Record<string, unknown> = {}, ms?: number): Promise<Record<string, unknown>> {
  const id = stand.send(d.connection(), { do: 'start', itemId: 'title-1', extraId: null, positionSec: 60, paused: false, ...ask }, ms);
  await expect.poll(() => stand.answered(id).length, { timeout: 15_000 }).toBe(1);
  return stand.answered(id)[0];
}

const videos = (d: Device) =>
  d.page.evaluate(() => [...document.querySelectorAll('video')].map((v) => ({ paused: v.paused, at: v.currentTime })));
const playsAt = async (d: Device, at: number) => expect.poll(() => videos(d)).toEqual([{ paused: false, at }]);
const path = (d: Device) => new URL(d.page.url()).pathname;

/** The times a device played, as spans. */
async function spans(d: Device): Promise<[number, number][]> {
  const log = await d.page.evaluate(() => (window as unknown as { playingLog: [number, boolean][] }).playingLog);
  const out: [number, number][] = [];
  let on = false;
  for (const [t, plays] of log) {
    if (plays && !on) out.push([t, t]);
    else if (plays) out[out.length - 1][1] = t;
    on = plays;
  }
  return out;
}

async function neverBoth(a: Device, b: Device): Promise<void> {
  const [x, y] = await Promise.all([spans(a), spans(b)]);
  for (const [from, to] of x) {
    for (const [since, until] of y) {
      expect(Math.min(to, until) - Math.max(from, since), `both played: ${from}-${to} and ${since}-${until}`).toBeLessThanOrEqual(0);
    }
  }
}

const saves = (session: string) => stand.log.filter((l): l is Extract<Logged, { kind: 'save' }> => l.kind === 'save' && l.session === session);
const index = (l: Logged | undefined) => (l ? stand.log.indexOf(l) : -1);
const takeOf = (session: string) => stand.log.find((l) => l.kind === 'take' && l.session === session);

/** `to` takes the title over from `from`, which hands it over at its place. */
async function move(from: Device, to: Device, at: number, paused = false): Promise<string> {
  const old = sessionOf(from)!;
  await from.page.locator('video').evaluate((v: HTMLVideoElement, t) => (v.currentTime = t), at);
  const answer = await start(to, { session: old, positionSec: at - 2, paused });
  expect(answer).toEqual({ done: true, state: paused ? 'paused' : 'playing', positionSec: at });
  const own = sessionOf(to)!;
  // The old one has gone, without a word.
  await expect(from.page.locator('video')).toHaveCount(0);
  await expect(from.page.getByRole('dialog')).toHaveCount(0);
  await expect(to.page.locator('video')).toHaveCount(1);
  expect(await videos(to)).toEqual([{ paused, at }]);
  // No place of the new one before the take was answered, none of the old
  // one after it handed over.
  for (const save of saves(own)) expect(index(save)).toBeGreaterThan(index(takeOf(own)));
  const handed = stand.log.find((l) => l.kind === 'handover' && l.old === old);
  expect(handed).toMatchObject({ answer: { done: true, state: paused ? 'paused' : 'playing', positionSec: at } });
  for (const save of saves(old)) expect(index(save)).toBeLessThan(index(handed));
  expect(saves(own).at(-1)).toMatchObject({ positionSec: at, status: 204 });
  await neverBoth(from, to);
  return own;
}

test('14.C24: a title goes there, back and there again, playing on from where it was', async () => {
  const a = await device();
  const b = await device();
  expect(a.connection().can).toEqual(expect.arrayContaining(['start', 'handover']));
  expect(await start(a)).toEqual({ done: true, state: 'playing', positionSec: 60 });
  expect(path(a)).toBe('/player/title-1');
  await playsAt(a, 60);
  await expect(a.page.getByText('from Living Room TV').first()).toBeVisible();
  await move(a, b, 100);
  await move(b, a, 200);
  await move(a, b, 300);
});

test('14.C24: a paused title moves paused and never plays', async () => {
  const a = await device();
  const b = await device();
  expect(await start(a, { paused: true })).toEqual({ done: true, state: 'paused', positionSec: 60 });
  await move(a, b, 90, true);
  expect(await spans(b)).toEqual([]);
});

test('14.C24: an extra moves as a title does', async () => {
  stand.answer = (p) =>
    p === '/api/v1/items/title-1'
      ? { id: 'title-1', type: 'movie', title: 'Pioneer One', extras: [{ id: 'e1', kind: 'trailer', title: 'Trailer', local: true, play_path: '/api/v1/items/title-1/extras/e1/play/master.m3u8', duration_ms: 600_000 }] }
      : undefined;
  const a = await device();
  const b = await device();
  expect(await start(a, { extraId: 'e1', positionSec: 5 })).toEqual({ done: true, state: 'playing', positionSec: 5 });
  expect(path(a)).toBe('/trailer/title-1/e1');
  const answer = await start(b, { extraId: 'e1', positionSec: 5, session: sessionOf(a) });
  expect(answer).toEqual({ done: true, state: 'playing', positionSec: 5 });
  await playsAt(b, 5);
  await expect(a.page.locator('video')).toHaveCount(0);
  expect(stand.log.filter((l) => l.kind === 'save')).toEqual([]);
  await neverBoth(a, b);
});

/** `a` plays; `b` is asked to take it over and cannot: `a` is not stopped. */
async function fails(a: Device, b: Device, reason: string, ask: Record<string, unknown> = {}, ms?: number): Promise<void> {
  const old = sessionOf(a)!;
  expect(await start(b, { session: old, ...ask }, ms)).toEqual({ done: false, reason });
  await expect.poll(() => path(b)).toBe('/');
  await expect(b.page.locator('video')).toHaveCount(0);
  await expect(b.page.getByRole('dialog')).toHaveCount(0);
  await playsAt(a, 60);
  expect(stand.log.filter((l) => l.kind === 'handover')).toEqual([]);
  expect(await spans(b)).toEqual([]);
}

test('14.C24: too slow to load in the time of the ask: not_now, and nothing was taken', async () => {
  const a = await device();
  const b = await device(() => ((window as unknown as { loadMs: number }).loadMs = 2_500));
  await start(a);
  await fails(a, b, 'not_now', {}, 5_500);
  expect(stand.log.filter((l) => l.kind === 'take')).toEqual([]);
});

test('14.C24: a take answered 500 is tried once more with a new session', async () => {
  const a = await device();
  const b = await device();
  await start(a);
  const old = sessionOf(a);
  stand.taking = (n) => (n === 1 ? { status: 500 } : undefined);
  expect(await start(b, { session: old })).toEqual({ done: true, state: 'playing', positionSec: 60 });
  expect(stand.log.filter((l) => l.kind === 'open' && l.from === old)).toHaveLength(2);
  expect(stand.log.filter((l) => l.kind === 'take').map((l) => (l as { status: number }).status)).toEqual([500, 200]);
  await playsAt(b, 60);
  await neverBoth(a, b);
});

test('14.C24: a take answered 500 twice is given up', async () => {
  const a = await device();
  const b = await device();
  await start(a);
  stand.taking = () => ({ status: 500 });
  await fails(a, b, 'not_now');
  expect(stand.log.filter((l) => l.kind === 'take')).toHaveLength(2);
});

test('14.C24: the old device closed in the middle: the new one plays on from the last place', async () => {
  const a = await device();
  const b = await device(() => ((window as unknown as { loadMs: number }).loadMs = 1_500));
  await start(a);
  const old = sessionOf(a);
  const id = stand.send(b.connection(), { do: 'start', itemId: 'title-1', session: old, positionSec: 60, paused: false });
  await expect.poll(() => stand.log.some((l) => l.kind === 'open' && l.from === old)).toBe(true);
  await a.page.close();
  await expect.poll(() => stand.answered(id).length, { timeout: 15_000 }).toBe(1);
  expect(stand.answered(id)[0]).toMatchObject({ done: true, positionSec: 60 });
});

test('14.C24: without sound it needs a click, before anything is opened or left', async () => {
  const a = await device();
  const b = await device(() => {
    HTMLMediaElement.prototype.play = () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
  });
  await start(a);
  const opened = stand.sessions().length;
  await fails(a, b, 'needs_click');
  expect(stand.sessions()).toHaveLength(opened);
  // A paused start needs none.
  expect(await start(b, { paused: true })).toMatchObject({ done: true, state: 'paused' });
});

test('14.C24: a title that plays here is left for one that can be had, and comes back where the other fails', async () => {
  const a = await device();
  const b = await device();
  await start(b, { itemId: 'title-2', positionSec: 40 });
  await start(a);
  stand.taking = () => ({ status: 500 });
  const old = sessionOf(a);
  expect(await start(b, { session: old })).toEqual({ done: false, reason: 'not_now' });
  await expect.poll(() => path(b)).toBe('/player/title-2');
  await playsAt(b, 40);
  await playsAt(a, 60);
});

test('14.C24: stop ends a start: it is answered not_now, and the page goes back', async () => {
  const a = await device();
  const b = await device(() => ((window as unknown as { loadMs: number }).loadMs = 4_000));
  await start(a);
  const old = sessionOf(a);
  const id = stand.send(b.connection(), { do: 'start', itemId: 'title-1', session: old, positionSec: 60, paused: false });
  await expect(b.page.locator('video')).toHaveCount(1);
  const pause = stand.send(b.connection(), { do: 'pause' });
  await expect.poll(() => stand.answered(pause)).toEqual([{ done: false, reason: 'not_now' }]);
  const stop = stand.send(b.connection(), { do: 'stop' });
  await expect.poll(() => stand.answered(stop)).toEqual([{ done: true }]);
  await expect.poll(() => stand.answered(id)).toEqual([{ done: false, reason: 'not_now' }]);
  await expect.poll(() => path(b)).toBe('/');
  await playsAt(a, 60);
});

test('14.C24: a click on the page ends a start', async () => {
  const b = await device(() => ((window as unknown as { loadMs: number }).loadMs = 4_000));
  const id = stand.send(b.connection(), { do: 'start', itemId: 'title-1', positionSec: 60, paused: false });
  await expect(b.page.locator('video')).toHaveCount(1);
  await b.page.mouse.click(400, 300);
  await expect.poll(() => stand.answered(id)).toEqual([{ done: false, reason: 'not_now' }]);
  await expect.poll(() => path(b)).toBe('/');
});

test('14.C24: of two tabs the one in front takes the start', async () => {
  // Something plays elsewhere: the second tab draws its bar once it has heard
  // from the first, and is there to be asked.
  stand.devices = [{ ref: 'd_tv', name: 'Living Room TV', kind: 'tv', connected: true, can: ['play'], playing: { session: 'sy', itemId: 'title-2', title: 'Sintel', state: 'paused', positionSec: 5, durationSec: 600, ageMs: 0 } }];
  const b = await device();
  const second = await b.context.newPage();
  await second.goto(`${origin}/`);
  await expect(second.locator('.chino-device-bar')).toBeVisible();
  const show = (page: Page, state: 'visible' | 'hidden') =>
    page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await show(b.page, 'hidden');
  await show(second, 'visible');
  expect(await start(b)).toMatchObject({ done: true });
  await expect(second.locator('video')).toHaveCount(1);
  await expect(b.page.locator('video')).toHaveCount(0);
});

test('14.C24: told its title was moved, a player that was not asked goes without a word at its next save', async () => {
  test.setTimeout(60_000);
  const a = await device();
  const b = await device();
  await start(a);
  const old = sessionOf(a)!;
  // The server cannot reach it as the title is taken.
  stand.taking = () => ({ deaf: true });
  await start(b, { session: old });
  await expect(a.page.locator('video')).toHaveCount(0, { timeout: 20_000 });
  await expect(a.page.getByText('this stream was stopped', { exact: false })).toHaveCount(0);
});

test('14.C24: a start that fails over the open controls of another device leaves no step behind', async () => {
  const b = await device(() => ((window as unknown as { loadMs: number }).loadMs = 4_000));
  stand.say(b.connection(), 'device', {
    ref: 'd_tv', name: 'Living Room TV', kind: 'tv', connected: true, can: ['play', 'pause'],
    playing: { session: 'sy', itemId: 'title-2', title: 'Sintel', state: 'playing', positionSec: 5, durationSec: 600, ageMs: 0 },
  });
  const before = await b.page.evaluate(() => history.length);
  await b.page.locator('.chino-device-bar').getByRole('button', { name: /Sintel/ }).click();
  await expect.poll(() => b.page.evaluate(() => JSON.stringify(history.state))).toContain('chino:controls');
  expect(await start(b, {}, 5_000)).toEqual({ done: false, reason: 'not_now' });
  await expect.poll(() => path(b)).toBe('/');
  await expect(b.page.locator('video')).toHaveCount(0);
  // The page's own entry, not the controls' one.
  expect(await b.page.evaluate(() => JSON.stringify(history.state))).not.toContain('chino:controls');
  expect(await b.page.evaluate(() => history.length)).toBe(before + 1);
});
