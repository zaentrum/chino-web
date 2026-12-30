// The full controls as a page has just been loaded (14.C20): the bar draws what
// the page before knew until the connection has said anything. A file of its
// own: a page's connection has spoken once, for good.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { emptyStorage } from '../test/playServer';
import { pass, setVisibility } from '../test/server';
import { devicesServer } from '../test/devicesServer';
import { canAsk } from '../lib/devices';
import { holdDevices } from '../lib/deviceHeld';
import { DeviceBar } from './DeviceBar';

vi.mock('react-oidc-context', () => import('../test/auth'));
vi.mock('../lib/runtimeConfig', async (original) => ({
  ...(await original<typeof import('../lib/runtimeConfig')>()),
  devicesOffered: () => true,
  getRuntimeConfig: () => null,
}));

afterEach(async () => {
  cleanup();
  await pass(10_000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await pass();
  }
}

test('14.C20: opened before the connection has said anything, what is pressed is asked', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', emptyStorage());
  vi.stubGlobal('sessionStorage', emptyStorage());
  await setVisibility('visible');
  const devices = devicesServer();
  const asks: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (String(url).endsWith('/ask')) {
      asks.push((JSON.parse(String(init.body)) as { do: string }).do);
      return new Response('{}');
    }
    return String(url).startsWith('/api/v1/me/devices') ? devices.fetch(String(url), init) : new Response('{}', { status: 404 });
  });
  holdDevices(
    window.sessionStorage,
    'anna',
    {
      ref: 'd_me',
      devices: [
        {
          ref: 'd_tv',
          name: 'Living Room TV',
          kind: 'tv',
          connected: true,
          can: canAsk(true),
          playing: { itemId: 'item-2', title: 'Pioneer One', state: 'playing', positionSec: 10, durationSec: 2000 },
          heardAt: Date.now(),
        },
      ],
    },
    Date.now(),
  );
  render(<DeviceBar />);
  await settle();
  fireEvent.click(within(screen.getByRole('region', { name: 'devices' })).getByRole('button', { name: /on Living Room TV/ }));
  await settle();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'forward 10 seconds' }));
  await settle();
  expect(asks).toEqual(['forward']);
});
