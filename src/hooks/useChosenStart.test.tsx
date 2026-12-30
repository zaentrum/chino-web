// A title's page while a device is chosen (hooks/useChosenStart.ts).

import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useChosenStart } from './useChosenStart';

vi.mock('react-oidc-context', () => import('../test/auth'));
const offered = { moves: false };
vi.mock('../lib/runtimeConfig', async (original) => ({
  ...(await original<typeof import('../lib/runtimeConfig')>()),
  deviceMovesOffered: () => offered.moves,
}));
vi.mock('./useBarDevices', () => ({
  sessionStore: () => sessionStorage,
  useBarDevices: () => ({
    account: 'anna',
    ref: 'd_me',
    devices: [{ ref: 'd_tv', name: 'TV', kind: 'tv', connected: true, can: ['play'], heardAt: 0, playing: { itemId: 'i1', session: 's1' } }],
  }),
}));

afterEach(cleanup);

test('14.C24: a server without moves: play on a title\u2019s page plays here, whatever is chosen', () => {
  sessionStorage.setItem('chino:deviceChosen', JSON.stringify({ account: 'anna', ref: 'd_tv' }));
  const { result } = renderHook(() => useChosenStart());
  expect(result.current.press('play', { itemId: 'i1', title: 'Pioneer One', code: null, over: false })).toBe(false);
});
