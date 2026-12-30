// The bar and the list of the person's other devices (spec/chino/casting.md
// 14.7.2, 14.7.3, 14.7.11; 14.C18), against a stand-in server: which device
// the bar is about and what it says, what its button asks, the list's rows,
// and what the next page shows before the connection has spoken.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { emptyStorage } from '../test/playServer';
import { pass, setVisibility } from '../test/server';
import { devicesServer, HELLO } from '../test/devicesServer';
import { TOKEN } from '../test/auth';
import { useDevices } from '../hooks/useDevices';
import { useHideDeviceBar } from '../hooks/useBarHidden';
import { DeviceBar } from './DeviceBar';

vi.mock('react-oidc-context', () => import('../test/auth'));
const offered = { devices: true, moves: false, config: null as null | { oidcIssuer: string; oidcClientId: { web: string }; features: object } };
vi.mock('../lib/runtimeConfig', async (original) => ({
  ...(await original<typeof import('../lib/runtimeConfig')>()),
  devicesOffered: () => offered.devices,
  getRuntimeConfig: () => offered.config,
  deviceMovesOffered: () => offered.moves,
}));

const HELD = 'chino:deviceBar';

beforeEach(async () => {
  vi.useFakeTimers();
  offered.devices = true;
  offered.moves = false;
  offered.config = null;
  vi.stubGlobal('localStorage', emptyStorage());
  vi.stubGlobal('sessionStorage', emptyStorage());
  // One tab: no channel to another.
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await setVisibility('visible');
});

afterEach(async () => {
  cleanup();
  // What is still out gives up, and frees the device for the next test.
  await pass(10_000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await pass();
  }
}

type More = Record<string, unknown>;
function device(ref: string, name: string, playing: More | null = null, more: More = {}) {
  return {
    ref,
    name,
    kind: 'tv',
    connected: true,
    can: ['play', 'pause', 'stop'],
    playing: playing && {
      itemId: 'item-1',
      title: 'Pioneer One',
      code: 'S01E03',
      state: 'playing',
      positionSec: 100,
      ageMs: 0,
      durationSec: 1000,
      rate: 1,
      startedAt: '2026-11-15T18:00:00Z',
      ...playing,
    },
    ...more,
  };
}
const TV = device('d_tv', 'Living Room TV', {});
const TABLET = device('d_tablet', "Alex's tablet", { title: 'Sprite Fright', code: null, state: 'paused', startedAt: '2026-11-15T17:00:00Z' }, { kind: 'tablet' });
const PHONE = device('d_phone', "Alex's phone", null, { kind: 'phone' });
const BEDROOM = device('d_bed', 'Bedroom TV');

function App({ zap = false }: { zap?: boolean }) {
  useDevices();
  useHideDeviceBar(zap);
  return <DeviceBar />;
}

function servers() {
  const devices = devicesServer();
  const asks: { url: string; authorization: string; body: unknown; signal: AbortSignal }[] = [];
  const to = {
    answer: (): Response | Promise<Response> | 'never' =>
      new Response(JSON.stringify({ state: 'paused', positionSec: 100 }), { status: 200 }),
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const u = String(url);
    if (u.endsWith('/ask')) {
      asks.push({
        url: u,
        authorization: (init.headers as Record<string, string>).Authorization,
        body: JSON.parse(String(init.body)),
        signal: init.signal!,
      });
      const answer = to.answer();
      return answer === 'never' ? new Promise<Response>(() => {}) : answer;
    }
    if (u.startsWith('/api/v1/me/devices')) return devices.fetch(u, init);
    if (u.endsWith('/stream-token')) {
      return new Response(JSON.stringify({ stream_token: 'st', expires_at: new Date(Date.now() + 3_600_000).toISOString() }));
    }
    return new Response('{}', { status: 404 });
  });
  return { devices, asks, to };
}

/** The tab has asked for the place and taken it. */
async function connected() {
  await settle();
  await pass(500);
}

async function open(list: unknown[] = [TV, TABLET, PHONE, BEDROOM]) {
  const s = servers();
  const view = render(<App />);
  await connected();
  s.devices.last().hello({ ...HELLO, ref: 'd_me', arrived: Date.now(), devices: list });
  await settle();
  const say = async (name: string, data: unknown) => {
    s.devices.last().event(name, data);
    await settle();
  };
  return { ...s, view, say };
}

const bar = () => screen.queryByRole('region', { name: 'devices' });
const inBar = () => within(bar()!);
const list = () => screen.queryByRole('dialog', { name: 'devices' });
const press = async (name: string) => {
  fireEvent.click(inBar().getByRole('button', { name }));
  await settle();
};
const openList = async () => {
  inBar().getByRole('button', { name: 'devices' }).focus();
  await press('devices');
};
const banner = () => screen.queryByRole('alert');

test('14.C18: no bar with no device, or none that plays', async () => {
  const s = await open([]);
  expect(bar()).toBeNull();
  await s.say('device', PHONE);
  await s.say('device', BEDROOM);
  expect(bar()).toBeNull();
});

test("14.C18: the contract's hello, as it is written", async () => {
  const s = servers();
  render(<App />);
  await connected();
  s.devices.last().hello();
  await settle();
  expect(inBar().getByText('Pioneer One — S01E03')).toBeTruthy();
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
});

test('14.C18: a name of 60 characters stands whole, cut by the bar alone', async () => {
  const name = 'The television in the small room under the roof, on the left';
  await open([device('d_tv', name, {})]);
  expect(name).toHaveLength(60);
  expect(inBar().getByText(`playing on ${name}`).className).toContain('truncate');
  await openList();
  expect(within(list()!).getByText(name).className).not.toContain('truncate');
});

test('14.C18: the bar is about the device that began last: its title with the code, what it does and where, its poster and how far it is', async () => {
  await open();
  expect(inBar().getByText('Pioneer One — S01E03')).toBeTruthy();
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
  const poster = bar()!.querySelector('img')!;
  expect(poster.getAttribute('src')).toBe('/api/v1/items/item-1/poster?stream=st');
  const line = () => (bar()!.querySelector('[data-device-line] div') as HTMLElement).style.width;
  expect(parseFloat(line())).toBeCloseTo(10, 0);
  await pass(10_000);
  expect(parseFloat(line())).toBeCloseTo(11, 0);
  expect(inBar().getByRole('button', { name: 'pause' })).toBeTruthy();
  // The bar itself is one button, named by the title and what the bar says of
  // it (14.C20); its two buttons are beside it, not in it.
  const itself = inBar().getByRole('button', { name: 'Pioneer One — S01E03, playing on Living Room TV' });
  expect(itself.contains(inBar().getByText('playing on Living Room TV'))).toBe(true);
  expect(itself.querySelector('button, a')).toBeNull();
  expect(inBar().getAllByRole('button')).toHaveLength(3);
});

test('14.C18: what the device says goes: paused, loading, no connection, a title nobody names, gone', async () => {
  const s = await open([TV]);
  await s.say('device', device('d_tv', 'Living Room TV', { state: 'paused' }));
  expect(inBar().getByText('paused on Living Room TV')).toBeTruthy();
  expect(inBar().getByRole('button', { name: 'play' })).toHaveProperty('disabled', false);
  await s.say('device', device('d_tv', 'Living Room TV', { state: 'loading' }));
  expect(inBar().getByText('loading on Living Room TV')).toBeTruthy();
  await s.say('device', device('d_tv', 'Living Room TV', {}, { connected: false }));
  expect(inBar().getByText('no connection to Living Room TV')).toBeTruthy();
  expect(inBar().getByRole('button', { name: 'pause' })).toHaveProperty('disabled', true);
  expect(inBar().getByRole('button', { name: 'devices' })).toHaveProperty('disabled', false);
  await s.say('device', device('d_tv', 'Living Room TV', { itemId: null, title: null, code: null, positionSec: null, durationSec: null }));
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
  // One line alone, and the button's name is it.
  expect(inBar().getByRole('button', { name: 'playing on Living Room TV' }).querySelectorAll('.truncate')).toHaveLength(1);
  expect(bar()!.querySelector('img')).toBeNull();
  expect(bar()!.querySelector('[data-device-line]')).toBeNull();
  await s.say('gone', { ref: 'd_tv' });
  expect(bar()).toBeNull();
});

test('14.C18: a title without a poster has the letters of its own title, not of the episode code', async () => {
  await open([device('d_tv', 'Living Room TV', { itemId: null })]);
  expect(inBar().getByText('PO').className).toContain('text-sm');
  expect(bar()!.querySelector('img')).toBeNull();
});

test('14.C18: a press asks the device once, by this browser; the bar says what the device last reported', async () => {
  const s = await open([TV]);
  s.to.answer = () => 'never';
  await press('pause');
  expect(s.asks.map(({ url, authorization, body }) => ({ url, authorization, body }))).toEqual([
    { url: '/api/v1/me/devices/d_tv/ask', authorization: `Bearer ${TOKEN}`, body: { by: 'd_me', do: 'pause' } },
  ]);
  const button = inBar().getByRole('button', { name: 'pause' });
  expect(button.getAttribute('aria-busy')).toBe('true');
  await press('pause');
  expect(s.asks).toHaveLength(1);
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
  await pass(2_900);
  expect(banner()).toBeNull();
  await pass(200);
  await settle();
  expect(banner()!.textContent).toContain("Living Room TV doesn't answer.");
  expect(s.asks[0].signal.aborted).toBe(true);
  expect(inBar().getByRole('button', { name: 'pause' }).getAttribute('aria-busy')).toBeNull();
  // Nothing is sent again, however long it takes.
  await pass(60_000);
  expect(s.asks).toHaveLength(1);
});

test('14.C18: the banner leaves with the device\'s next report, or when put away', async () => {
  const s = await open([TV]);
  s.to.answer = () => new Response('{"error":"device_no_answer"}', { status: 504 });
  await press('pause');
  expect(banner()!.textContent).toContain("Living Room TV doesn't answer.");
  await s.say('device', device('d_tablet', "Alex's tablet"));
  expect(banner()).not.toBeNull();
  await pass(10);
  await s.say('device', TV);
  expect(banner()).toBeNull();
  await press('pause');
  fireEvent.click(screen.getByRole('button', { name: 'dismiss' }));
  await settle();
  expect(banner()).toBeNull();
});

test('14.C18: word of the device that came before the answer did, or its leaving, leaves no banner', async () => {
  const s = await open([TV, TABLET]);
  let answer = (_: Response) => {};
  s.to.answer = () => new Promise<Response>((done) => (answer = done));
  const late = () => answer(new Response('{"error":"device_no_answer"}', { status: 504 }));
  await press('pause');
  await pass(10);
  await s.say('device', TV);
  late();
  await settle();
  expect(banner()).toBeNull();
  await press('pause');
  late();
  await settle();
  expect(banner()).not.toBeNull();
  await s.say('gone', { ref: 'd_tv' });
  expect(banner()).toBeNull();
});

test('14.C18: a press begun on one device\'s button asks no other when the bar turns before it ends', async () => {
  const s = await open([TV]);
  const button = () => inBar().getByRole('button', { name: 'pause' });
  const starts = [
    () => fireEvent.pointerDown(button()),
    () => fireEvent.keyDown(button(), { key: ' ' }),
  ];
  for (const [i, begin] of starts.entries()) {
    begin();
    await s.say('device', device(`d_${i}`, `TV ${i}`, { startedAt: `2026-11-15T2${i}:00:00Z` }));
    expect(inBar().getByText(`playing on TV ${i}`)).toBeTruthy();
    fireEvent.click(button());
    await settle();
    expect(s.asks).toHaveLength(0);
  }
  // A key held while the bar turns repeats: it begins nothing anew.
  fireEvent.keyDown(button(), { key: 'Enter' });
  await s.say('device', device('d_5', 'TV 5', { startedAt: '2026-11-15T23:00:00Z' }));
  fireEvent.keyDown(button(), { key: 'Enter', repeat: true });
  fireEvent.click(button());
  await settle();
  expect(s.asks).toHaveLength(0);
  await s.say('gone', { ref: 'd_5' });
  // A press begun on the button as it is now asks.
  fireEvent.pointerDown(button());
  await press('pause');
  expect(s.asks.map((a) => a.url)).toEqual(['/api/v1/me/devices/d_1/ask']);
});

test('14.C18: a press that began as the button said pause and ends as it says play asks nothing', async () => {
  const s = await open([TV]);
  const button = (name: string) => inBar().getByRole('button', { name });
  for (const begin of [() => fireEvent.pointerDown(button('pause')), () => fireEvent.keyDown(button('pause'), { key: ' ' })]) {
    begin();
    // The device pauses by itself before the press ends.
    await s.say('device', device('d_tv', 'Living Room TV', { state: 'paused' }));
    fireEvent.click(button('play'));
    await settle();
    expect(s.asks).toHaveLength(0);
    await s.say('device', TV);
  }
  fireEvent.pointerDown(button('pause'));
  await press('pause');
  expect(s.asks.map((a) => a.body)).toEqual([{ by: 'd_me', do: 'pause' }]);
});

test('14.C18: a page the browser kept comes back with what it knew where that is at most 10 seconds old', async () => {
  const s = await open([TV]);
  const page = (what: 'pagehide' | 'pageshow') =>
    act(async () => {
      window.dispatchEvent(new PageTransitionEvent(what, { persisted: true }));
    });
  const hello = async () => {
    s.devices.last().hello({ ...HELLO, ref: 'd_me', arrived: Date.now(), devices: [TV] });
    await settle();
  };
  await page('pagehide');
  // Nothing changes on the page that goes.
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
  vi.setSystemTime(Date.now() + 6_000);
  await page('pageshow');
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
  // Without a hello it goes as what it knew turns 10 seconds old.
  await connected();
  await pass(3_000);
  expect(bar()).not.toBeNull();
  await pass(600);
  await settle();
  expect(bar()).toBeNull();
  await hello();
  expect(bar()).not.toBeNull();
  // Longer away: nothing until hello.
  await page('pagehide');
  vi.setSystemTime(Date.now() + 10_100);
  await page('pageshow');
  // At once, before any timer has run.
  expect(bar()).toBeNull();
  await connected();
  await hello();
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
});

test('14.C18: the focus stays in the open list, also where the row that had it is a button no more', async () => {
  const s = await open([TV, TABLET]);
  await openList();
  const row = () => within(list()!).getByRole('button');
  act(() => row().focus());
  // The tablet begins anew: the bar is about it, and its row no button.
  await s.say('device', { ...TABLET, playing: { ...TABLET.playing!, startedAt: '2026-11-15T19:00:00Z' } });
  expect(document.activeElement).toBe(list());
  // And where the row's device leaves: the TV's is the button now.
  act(() => row().focus());
  await s.say('gone', { ref: 'd_tv' });
  expect(document.activeElement).toBe(list());
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await settle();
  expect(list()).toBeNull();
});

test('14.C18: the choice ends as the chosen device leaves, and doesn\'t come back with it', async () => {
  const s = await open();
  await openList();
  fireEvent.click(within(list()!).getByRole('button'));
  await settle();
  expect(inBar().getByText("paused on Alex's tablet")).toBeTruthy();
  await s.say('gone', { ref: 'd_tablet' });
  await s.say('device', TABLET);
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
});

test('14.C18: while this browser has no connection, the bar goes after 10 seconds', async () => {
  const s = await open([TV]);
  s.devices.refuse = () => 'down';
  s.devices.last().close();
  await settle();
  await pass(9_000);
  expect(bar()).not.toBeNull();
  await pass(1_100);
  await settle();
  expect(bar()).toBeNull();
});

test('14.C18: a refusal says the words of 14.10; not_now and too many asks say nothing', async () => {
  const s = await open([TV]);
  const refused = (reason: string) => () => new Response(JSON.stringify({ error: 'device_refused', reason }), { status: 409 });
  for (const [answer, words] of [
    [refused('cannot_play'), "Living Room TV can't play this title."],
    [refused('needs_click'), 'Living Room TV needs a click first.'],
    [refused('not_now'), null],
    [() => new Response('{"error":"too_many_asks"}', { status: 429 }), null],
  ] as const) {
    s.to.answer = answer;
    await press('pause');
    if (words) expect(banner()!.textContent).toContain(words);
    else expect(banner()).toBeNull();
  }
  expect(s.asks).toHaveLength(4);
});

test('14.C18: the list has this browser, the bar\'s device, then the others by name, with what each does', async () => {
  await open();
  await openList();
  const rows = within(list()!).getAllByRole('listitem');
  expect(rows.map((r) => r.textContent)).toEqual([
    'this browser',
    'Living Room TVPioneer One — S01E03playing',
    "Alex's phone",
    "Alex's tabletSprite Frightpaused",
    'Bedroom TV',
  ]);
  // Only a row that plays another title can be pressed.
  expect(within(list()!).getAllByRole('button').map((b) => b.textContent)).toEqual(["Alex's tabletSprite Frightpaused"]);
  expect(rows[1].querySelector('[aria-current="true"]')).not.toBeNull();
  expect(document.activeElement).toBe(list());
});

test('14.C18: a row that plays another title turns the bar to it, and the focus goes back to devices', async () => {
  const s = await open();
  await openList();
  fireEvent.click(within(list()!).getByRole('button'));
  await settle();
  expect(list()).toBeNull();
  expect(inBar().getByText('paused on Alex\'s tablet')).toBeTruthy();
  expect(document.activeElement).toBe(inBar().getByRole('button', { name: 'devices' }));
  await press('play');
  expect(s.asks.at(-1)!.url).toBe('/api/v1/me/devices/d_tablet/ask');
  // The choice ends with what it chose: another that began later takes no
  // place, and the chosen one leaving does.
  await s.say('device', device('d_bed', 'Bedroom TV', { startedAt: '2026-11-15T19:00:00Z' }));
  expect(inBar().getByText("paused on Alex's tablet")).toBeTruthy();
  await s.say('gone', { ref: 'd_tablet' });
  expect(inBar().getByText('playing on Bedroom TV')).toBeTruthy();
});

test('14.C18: Escape or a click beside closes the list, focus back to its button; Tab stays in it', async () => {
  await open();
  for (const close of [
    () => fireEvent.keyDown(list()!, { key: 'Escape' }),
    () => fireEvent.click(document.querySelector('[data-device-beside]')!),
  ]) {
    await openList();
    fireEvent.keyDown(list()!, { key: 'Tab' });
    expect(document.activeElement).toBe(within(list()!).getByRole('button'));
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(within(list()!).getByRole('button'));
    close();
    await settle();
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(inBar().getByRole('button', { name: 'devices' }));
  }
});

test('14.C18: two devices of one name stay two rows, and one without a name is "the device"', async () => {
  await open([TV, device('d_two', 'Living Room TV'), device('d_none', '')]);
  await openList();
  expect(within(list()!).getAllByText('Living Room TV')).toHaveLength(2);
  expect(within(list()!).getByText('the device')).toBeTruthy();
});

test('14.C18: zap has no bar, and a server without the feature none', async () => {
  const s = await open([TV]);
  s.view.rerender(<App zap />);
  await settle();
  expect(bar()).toBeNull();
  s.view.rerender(<App />);
  await settle();
  expect(bar()).not.toBeNull();
  cleanup();
  offered.devices = false;
  sessionStorage.setItem(HELD, JSON.stringify({ account: 'anna', at: Date.now(), state: { ref: 'd_me', devices: [{ ...TV, heardAt: Date.now() }] } }));
  render(<App />);
  await settle();
  expect(bar()).toBeNull();
});

const held = (more: More = {}) =>
  sessionStorage.setItem(
    HELD,
    JSON.stringify({ account: 'anna', at: Date.now(), state: { ref: 'd_me', devices: [{ ...TV, heardAt: Date.now() }] }, ...more }),
  );

test('14.C18: the next page draws the bar at once from what the tab knew, until hello says what is so', async () => {
  const s = servers();
  held();
  render(<App />);
  // The first frame: before anything is asked or answered.
  expect(inBar().getByText('playing on Living Room TV')).toBeTruthy();
  await connected();
  s.devices.last().hello({ ...HELLO, ref: 'd_me', arrived: Date.now(), devices: [] });
  await settle();
  expect(bar()).toBeNull();
});

test('14.C18: as the page goes, what the tab knows is held for the next one, of this account', async () => {
  await open([TV]);
  expect(sessionStorage.getItem(HELD)).toBeNull();
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'));
  });
  const kept = JSON.parse(sessionStorage.getItem(HELD)!) as { account: string; state: { ref: string; devices: { ref: string }[] } };
  expect(kept.account).toBe('anna');
  expect(kept.state.ref).toBe('d_me');
  expect(kept.state.devices.map((d) => d.ref)).toEqual(['d_tv']);
});

test('14.C18: what the tab knew runs out after 10 seconds, and is not shown to another account', async () => {
  servers();
  held({ at: Date.now() - 4_000 });
  render(<App />);
  await pass(5_900);
  expect(bar()).not.toBeNull();
  await pass(200);
  expect(bar()).toBeNull();
  cleanup();
  for (const more of [{ account: 'sam' }, { at: Date.now() - 10_000 }]) {
    held(more);
    render(<App />);
    expect(bar()).toBeNull();
    cleanup();
  }
});

test('14.C18: a page loaded while the browser keeps another account shows nothing held, from its first frame', async () => {
  offered.config = { oidcIssuer: 'https://id.example.org', oidcClientId: { web: 'chino' }, features: {} };
  servers();
  held();
  const other = `header.${btoa(JSON.stringify({ sub: 'sam' }))}.signature`;
  localStorage.setItem('oidc.user:https://id.example.org:chino', JSON.stringify({ access_token: other }));
  render(<App />);
  expect(bar()).toBeNull();
});

test('14.C18: another account signed in in another tab: the bar is gone, what was held too', async () => {
  offered.config = { oidcIssuer: 'https://id.example.org', oidcClientId: { web: 'chino' }, features: {} };
  servers();
  held();
  render(<App />);
  expect(bar()).not.toBeNull();
  const other = `header.${btoa(JSON.stringify({ sub: 'sam' }))}.signature`;
  await act(async () => {
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'oidc.user:https://id.example.org:chino', newValue: JSON.stringify({ access_token: other }) }),
    );
  });
  await settle();
  expect(bar()).toBeNull();
});

test('14.C24: a chosen device that plays nothing has its bar only where the server moves titles', async () => {
  for (const moves of [false, true]) {
    offered.moves = moves;
    sessionStorage.setItem('chino:deviceChosen', JSON.stringify({ account: 'anna', ref: 'd_bed' }));
    await open([BEDROOM]);
    if (moves) expect(inBar().getByText('ready on Bedroom TV')).toBeTruthy();
    else expect(bar()).toBeNull();
    cleanup();
  }
});
