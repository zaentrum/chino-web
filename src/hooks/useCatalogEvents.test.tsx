// The live catalog's stream is the signed-in person's: none is asked for with
// an access token that has run out, while the start renews it.

import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TOKEN } from '../test/auth';

const auth = { isLoading: false, isAuthenticated: false, user: { access_token: 'run-out' } };
vi.mock('react-oidc-context', () => ({ useAuth: () => auth }));

import { useCatalogEvents } from './useCatalogEvents';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('asks for the stream once signed in, not with an access token that has run out', () => {
  const asked: unknown[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    asked.push((init.headers as Record<string, string>).Authorization);
    return new Promise<Response>(() => {});
  });
  const { rerender } = renderHook(() => useCatalogEvents());
  expect(asked).toEqual([]);
  auth.isAuthenticated = true;
  auth.user = { access_token: TOKEN };
  rerender();
  expect(asked).toEqual([`Bearer ${TOKEN}`]);
});
