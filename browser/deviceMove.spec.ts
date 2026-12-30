// This browser as the remote of a person's other devices (spec/chino/casting.md
// 14.7.3 and 14.7.7; 14.C24), in Chromium: a title moved between browsers of
// one account from the bar, from this browser's row and from the player, play
// on a title's page while a device is chosen, and what is said where a move
// fails. At no time do two play. The app is built as it ships; sign-in,
// chino-api and its devices are invented (devicesStand.ts), and the video
// element is stood in for.
import { expect, test, chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { devicesStand, standInVideo, type Connection } from './devicesStand';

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
  stand.devices = [];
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
  name: string;
  ref: string;
  page: Page;
  connection: () => Connection;
}

/** A browser of its own, connected; the others know it by `name`. */
async function device(name: string): Promise<Device> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  contexts.push(context);
  await context.addInitScript(standInVideo);
  await context.addInitScript(notePlaying);
  const page = await context.newPage();
  const ref = `d_${name.split(' ')[0]}`;
  const connection = await joined(() => page.goto(`${origin}/`));
  stand.relay[ref] = () => device.connection();
  const device: Device = { name, ref, page, connection };
  return device;
}

/** The connection a page load opens; a browser loaded again keeps its id. */
async function joined(load: () => Promise<unknown>): Promise<() => Connection> {
  const before = new Set(stand.live());
  await load();
  const fresh = () => stand.live().find((c) => !before.has(c));
  await expect.poll(() => Boolean(fresh())).toBe(true);
  const id = fresh()!.id;
  return () => stand.live().find((c) => c.id === id)!;
}

/** The play session a device plays in now. */
const sessionOf = (d: Device) => stand.sessions().filter((s) => !s.over && s.device.endsWith(`/${d.connection().id}`)).at(-1)?.id;

const videos = (d: Device) =>
  d.page.evaluate(() => [...document.querySelectorAll('video')].map((v) => ({ paused: v.paused, at: v.currentTime })));
const playsAt = async (d: Device, at: number) => expect.poll(() => videos(d), { timeout: 15_000 }).toEqual([{ paused: false, at }]);
const path = (d: Device) => new URL(d.page.url()).pathname;

/** What `to` is told of `d`: what it plays now, or nothing. */
async function tell(to: Device, d: Device, can = ['play', 'pause', 'seek', 'stop', 'start', 'handover']) {
  // A player that was left may load its page again: both are waited for.
  await expect.poll(() => Boolean(to.connection() && d.connection())).toBe(true);
  const session = sessionOf(d);
  const v = session ? (await videos(d))[0] : undefined;
  const playing = session && v
    ? {
        session,
        itemId: 'title-1',
        title: 'Pioneer One',
        state: v.paused ? 'paused' : 'playing',
        positionSec: v.at,
        ageMs: 0,
        durationSec: 600,
        startedAt: new Date().toISOString(),
        audio: null,
        subtitle: null,
      }
    : null;
  stand.say(to.connection(), 'device', { ref: d.ref, name: d.name, kind: 'tv', connected: true, can, playing });
}

/** `d` plays the title from `at`, opened as its own person would. */
async function plays(d: Device, at: number) {
  d.connection = await joined(() => d.page.goto(`${origin}/player/title-1`));
  await expect.poll(() => sessionOf(d)).toBeTruthy();
  await expect.poll(async () => (await videos(d))[0]?.paused).toBe(false);
  await d.page.locator('video').evaluate((v: HTMLVideoElement, t) => (v.currentTime = t), at);
}

/** The times a device played, as spans. */
async function spans(d: Device): Promise<[number, number][]> {
  const log = await d.page.evaluate(() => (window as unknown as { playingLog: [number, boolean][] }).playingLog);
  const out: [number, number][] = [];
  let on = false;
  for (const [t, playing] of log) {
    if (playing && !on) out.push([t, t]);
    else if (playing) out[out.length - 1][1] = t;
    on = playing;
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

const bar = (d: Device) => d.page.locator('.chino-device-bar');
const openList = async (d: Device) => d.page.getByRole('button', { name: 'devices', exact: true }).click();
const list = (d: Device) => d.page.getByRole('dialog', { name: 'devices' });
const row = (d: Device, name: string) => list(d).getByRole('button', { name: new RegExp(name) });
const starts = () => stand.asks.filter((a) => a.body.do === 'start');

test('14.C24: a row that plays nothing takes the bar’s title, and the choice goes with it', async () => {
  const from = await device('Kitchen TV');
  const to = await device('Bedroom TV');
  const remote = await device('Phone');
  await plays(from, 100);
  await tell(remote, from);
  await tell(remote, to);
  await expect(bar(remote)).toContainText('playing on Kitchen TV');
  await openList(remote);
  await row(remote, 'Bedroom TV').click();
  await expect(bar(remote)).toContainText('loading on Bedroom TV');
  await playsAt(to, 100);
  await expect(from.page.locator('video')).toHaveCount(0);
  await expect(from.page.getByRole('dialog')).toHaveCount(0);
  await neverBoth(from, to);
  expect(starts()).toHaveLength(1);
  expect(starts()[0].body).toMatchObject({ by: 'd_me', itemId: 'title-1', positionSec: 100, paused: false });
  // It is the chosen one: the bar is about it.
  await tell(remote, from);
  await tell(remote, to);
  await expect(bar(remote)).toContainText('playing on Bedroom TV');
  expect(await remote.page.evaluate(() => sessionStorage.getItem('chino:deviceChosen'))).toContain(to.ref);
});

test('14.C24: there, back and there again: from this browser’s row and from the player', async () => {
  const tv = await device('Kitchen TV');
  const here = await device('Phone');
  await plays(tv, 50);
  await tell(here, tv);
  // To here.
  await openList(here);
  await row(here, 'this browser').click();
  await playsAt(here, 50);
  expect(path(here)).toBe('/player/title-1');
  await expect(here.page.getByText('from Kitchen TV').first()).toBeVisible();
  await expect(tv.page.locator('video')).toHaveCount(0);
  // And away again, from the player's button.
  await tell(here, tv);
  await here.page.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 80));
  await here.page.mouse.move(100, 100);
  await openList(here);
  await expect(list(here).getByRole('button', { name: /this browser/ })).toHaveCount(0);
  await row(here, 'Kitchen TV').click();
  await playsAt(tv, 80);
  // Back leads to where the title came from, its bar about the device.
  await expect.poll(() => path(here)).toBe('/');
  await expect(here.page.locator('video')).toHaveCount(0);
  await tell(here, tv);
  await expect(bar(here)).toContainText('playing on Kitchen TV');
  // And here once more.
  await tv.page.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 90));
  await tell(here, tv);
  await openList(here);
  await row(here, 'this browser').click();
  await playsAt(here, 90);
  await expect(tv.page.locator('video')).toHaveCount(0);
  await neverBoth(tv, here);
});

test('14.C24: moved from a player whose page loads anew as it goes, the choice is made before it goes', async () => {
  const tv = await device('Kitchen TV');
  // Listed from the next load on: the page the player leaves for is told of it
  // too, without which its hello would end the choice.
  stand.devices = [{ ref: tv.ref, name: tv.name, kind: 'tv', connected: true, can: ['start'], playing: null }];
  const here = await device('Phone');
  await plays(here, 40);
  await here.page.mouse.move(100, 100);
  await openList(here);
  await row(here, 'Kitchen TV').click();
  await playsAt(tv, 40);
  // A player opened by its address leaves for the title's page, loaded anew.
  await expect.poll(() => path(here)).toBe('/i/title-1');
  expect(await here.page.evaluate(() => sessionStorage.getItem('chino:deviceChosen'))).toContain(tv.ref);
  await neverBoth(tv, here);
});

test('14.C24: a move that fails says why, and the title never stops', async () => {
  const from = await device('Kitchen TV');
  const remote = await device('Phone');
  await plays(from, 30);
  await tell(remote, from);
  stand.say(remote.connection(), 'device', { ref: 'd_Bedroom', name: 'Bedroom TV', kind: 'tv', connected: true, can: ['start'], playing: null });
  stand.asked = () => ({ status: 409, body: { error: 'device_refused', reason: 'cannot_play' }, ms: 1_500 });
  await openList(remote);
  await row(remote, 'Bedroom TV').click();
  await expect(bar(remote)).toContainText('loading on Bedroom TV');
  // One start at a time: a second press on a row asks nothing.
  await openList(remote);
  await row(remote, 'Bedroom TV').click();
  await expect(remote.page.getByText("Bedroom TV can't play this title.")).toBeVisible();
  expect(starts()).toHaveLength(1);
  await expect(bar(remote)).toContainText('playing on Kitchen TV');
  expect(await videos(from)).toEqual([{ paused: false, at: 30 }]);
  expect((await spans(from)).length).toBe(1);
});

test('14.C24: in the player, the sentence stands among its messages and the title plays on', async () => {
  const here = await device('Phone');
  await plays(here, 5);
  stand.say(here.connection(), 'device', { ref: 'd_Bedroom', name: 'Bedroom TV', kind: 'tv', connected: true, can: ['start'], playing: null });
  stand.asked = () => ({ status: 409, body: { error: 'device_refused', reason: 'too_many_streams' }, ms: 1_500 });
  await here.page.mouse.move(100, 100);
  await openList(here);
  await row(here, 'Bedroom TV').click();
  await expect(here.page.getByText('loading on Bedroom TV').first()).toBeVisible();
  await expect(here.page.getByText('This account already plays on as many devices as it may.')).toBeVisible();
  expect(path(here)).toBe('/player/title-1');
  expect((await spans(here)).length).toBe(1);
  expect((await videos(here))[0].paused).toBe(false);
});

test('14.C24: while a device is chosen, play on a title’s page starts on it', async () => {
  const tv = { ref: 'd_Bedroom', name: 'Bedroom TV', kind: 'tv', connected: true, can: ['play', 'start'], playing: null };
  // Listed from the first load on: a choice of a device that isn't listed ends.
  stand.devices = [tv];
  const remote = await device('Phone');
  await remote.page.evaluate(() => sessionStorage.setItem('chino:deviceChosen', JSON.stringify({ account: 'robin', ref: 'd_Bedroom' })));
  remote.connection = await joined(() => remote.page.goto(`${origin}/i/title-1`));
  await expect(bar(remote)).toContainText('ready on Bedroom TV');
  await expect(bar(remote).getByRole('button', { name: /^(play|pause)$/ })).toHaveCount(0);
  stand.asked = () => ({ ms: 2_000 });
  const play = remote.page.getByRole('button', { name: 'play', exact: true });
  await play.click();
  await expect(bar(remote)).toContainText('loading on Bedroom TV');
  await play.click();
  await expect.poll(() => starts().length).toBe(1);
  expect(starts()[0].body).toMatchObject({ do: 'start', itemId: 'title-1' });
  expect(path(remote)).toBe('/i/title-1');
  expect(await videos(remote)).toEqual([]);
  await expect(bar(remote)).toContainText('ready on Bedroom TV');
});

test('14.C24: a stop goes out at once while a start is waited for, and ends it', async () => {
  const tv = {
    ref: 'd_Bedroom',
    name: 'Bedroom TV',
    kind: 'tv',
    connected: true,
    can: ['play', 'pause', 'stop', 'start'],
    playing: { session: 'sx', itemId: 'title-2', title: 'Sintel', state: 'playing', positionSec: 5, durationSec: 600, ageMs: 0 },
  };
  stand.devices = [tv];
  const remote = await device('Phone');
  await remote.page.evaluate(() => sessionStorage.setItem('chino:deviceChosen', JSON.stringify({ account: 'robin', ref: 'd_Bedroom' })));
  remote.connection = await joined(() => remote.page.goto(`${origin}/i/title-1`));
  await expect(bar(remote)).toContainText('playing on Bedroom TV');
  stand.asked = (body) => (body.do === 'start' ? { ms: 15_000 } : {});
  await remote.page.getByRole('button', { name: 'play', exact: true }).click();
  await expect(bar(remote)).toContainText('loading on Bedroom TV');
  await bar(remote).getByRole('button', { name: /Bedroom TV/ }).click();
  await remote.page.getByRole('button', { name: 'stop', exact: true }).click();
  await expect.poll(() => stand.asks.map((a) => a.body.do), { timeout: 3_000 }).toEqual(['start', 'stop']);
  await expect(bar(remote)).not.toContainText('loading on');
});
