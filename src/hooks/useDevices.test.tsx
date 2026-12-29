// What the tab does for the person's other devices (spec/portal/people.md, A
// person's own devices; 14.C14) as the browser and the sign-in change under
// it, against a stand-in server: when the connection is opened anew, with whose
// bearer, saying what of this browser.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { emptyStorage } from '../test/playServer';
import { pass, setVisibility } from '../test/server';
import { devicesServer, HELLO } from '../test/devicesServer';
import { setDevicesShown, useDevices } from './useDevices';
import { CATALOG_UPDATED, useCatalogEvents } from './useCatalogEvents';

const tokenOf = (sub: string, nth = 1) => `header.${btoa(JSON.stringify({ sub, nth }))}.signature`;
const auth = vi.hoisted(() => ({ token: '' }));
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isLoading: false, isAuthenticated: true, user: { access_token: auth.token } }),
}));
const ISSUER = 'https://id.example.org';
vi.mock('../lib/runtimeConfig', async (original) => ({
  ...(await original<typeof import('../lib/runtimeConfig')>()),
  devicesOffered: () => true,
  getRuntimeConfig: () => ({ oidcIssuer: ISSUER, oidcClientId: { web: 'chino' }, features: {} }),
}));

beforeEach(async () => {
  vi.useFakeTimers();
  auth.token = tokenOf('anna');
  vi.stubGlobal('localStorage', emptyStorage());
  vi.stubGlobal('sessionStorage', emptyStorage());
  // One tab: no channel to another.
  vi.stubGlobal('BroadcastChannel', undefined);
  await setVisibility('visible');
});

afterEach(() => {
  cleanup();
  setDevicesShown(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle() {
  for (let i = 0; i < 6; i++) await pass();
}

function App() {
  useDevices();
  useCatalogEvents();
  return null;
}

async function open() {
  const devices = devicesServer();
  /** How often the catalog's own route was asked. */
  const events = { asked: 0 };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (String(url) === '/api/v1/events') {
      events.asked++;
      return new Response(new ReadableStream(), { status: 200 });
    }
    return devices.fetch(String(url), init);
  });
  const view = render(<App />);
  await settle();
  await pass(500);
  const hello = async () => {
    devices.last().hello({ ...HELLO, arrived: Date.now() });
    await settle();
  };
  const event = async (name: string) => {
    await act(async () => {
      window.dispatchEvent(new Event(name));
    });
    await settle();
  };
  return { devices, events, view, hello, event };
}

test('the network back opens the connection anew', async () => {
  const s = await open();
  await s.hello();
  await s.event('online');
  expect(s.devices.opened).toHaveLength(2);
  expect(s.devices.live()).toEqual([s.devices.last()]);
});

test('a renewed sign-in opens the next connection with its bearer', async () => {
  const s = await open();
  await s.hello();
  auth.token = tokenOf('anna', 2);
  await act(async () => {
    s.view.rerender(<App />);
  });
  await settle();
  expect(s.devices.opened.map((c) => c.authorization)).toEqual([`Bearer ${tokenOf('anna')}`, `Bearer ${tokenOf('anna', 2)}`]);
});

test('once the browser keeps another account, no request goes with the bearer of the one before', async () => {
  const s = await open();
  await s.hello();
  // Signed in as somebody else in another tab; its event has not come yet.
  localStorage.setItem(`oidc.user:${ISSUER}:chino`, JSON.stringify({ access_token: tokenOf('sam') }));
  await s.event('online');
  await pass(10_000);
  expect(s.devices.tries).toBe(1);
});

test('the connection says whether this browser shows on the other devices, as it is switched', async () => {
  const s = await open();
  await s.hello();
  expect(s.devices.last().body.shown).toBe(true);
  await act(async () => setDevicesShown(false));
  await settle();
  expect(s.devices.last().body.shown).toBe(false);
  expect(s.devices.opened).toHaveLength(2);
});

test('where a page cannot set the volume it does not offer it', async () => {
  const usual = Object.getOwnPropertyDescriptor(window.HTMLMediaElement.prototype, 'volume')!;
  // As on an iPhone: the level stays where it is.
  Object.defineProperty(window.HTMLMediaElement.prototype, 'volume', { configurable: true, get: () => 1, set: () => {} });
  try {
    const s = await open();
    expect(s.devices.last().body.can).toContain('pause');
    expect(s.devices.last().body.can).not.toContain('volume');
  } finally {
    Object.defineProperty(window.HTMLMediaElement.prototype, 'volume', usual);
  }
});

test("as the server starts to refuse the connection, the catalog's own route has the app read once", async () => {
  const s = await open();
  await s.hello();
  const read = vi.fn();
  window.addEventListener(CATALOG_UPDATED, read);
  s.devices.refuse = () => ({ status: 404 });
  s.devices.last().close();
  await pass(2_000);
  await settle();
  await pass(2_000);
  expect(s.events.asked).toBe(1);
  expect(read).toHaveBeenCalledTimes(1);
  window.removeEventListener(CATALOG_UPDATED, read);
});
