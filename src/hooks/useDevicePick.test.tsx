// What a row of the list does to the choice (hooks/useDevicePick.ts).

import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { chooseDevice, chosenDevice } from '../lib/deviceHeld';
import { useDevicePick } from './useDevicePick';

vi.mock('react-oidc-context', () => import('../test/auth'));

beforeEach(() => void sessionStorage.clear());
afterEach(cleanup);

test('14.C24: this browser\u2019s row ends the choice, also where it moves the title here', () => {
  const { result } = renderHook(() => useDevicePick('anna'));
  for (const does of ['here', 'unchoose'] as const) {
    chooseDevice(sessionStorage, 'anna', 'd_tv');
    result.current(does, null, null);
    expect(chosenDevice(sessionStorage, 'anna')).toBeNull();
  }
});
