// When the app reads again because its event stream to chino-api was gone: the
// hook itself, against streams a test opens, ends and refuses, under a sign-in
// a test renews.

import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pass } from '../test/server';
import { CATALOG_UPDATED, useCatalogEvents } from './useCatalogEvents';

const sign = vi.hoisted(() => ({ token: 'first', expired: false }));
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { access_token: sign.token, expired: sign.expired } }),
}));

/** The token of each request for the stream, in order. */
let asked: string[];
/** What the next request is answered with. */
let status: number;
/** The stream last opened. */
let open: ReadableStreamDefaultController<Uint8Array>;
let reads: number;

const count = () => {
  reads += 1;
};

/** The hook, mounted; `renew` hands it another token. */
function mount() {
  const hook = renderHook(() => useCatalogEvents());
  return async (token: string) => {
    sign.token = token;
    hook.rerender();
    await pass();
  };
}

const note = () => open.enqueue(new TextEncoder().encode('data: {"type":"catalog.updated"}\n\n'));

describe('the event stream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sign.token = 'first';
    sign.expired = false;
    asked = [];
    status = 200;
    reads = 0;
    vi.stubGlobal('fetch', async (_input: string, init: RequestInit) => {
      asked.push((init.headers as Record<string, string>).Authorization.slice('Bearer '.length));
      if (status !== 200) return { ok: false, status, body: null };
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          open = controller;
          init.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
        },
      });
      return { ok: true, status, body };
    });
    window.addEventListener(CATALOG_UPDATED, count);
  });
  afterEach(() => {
    cleanup();
    window.removeEventListener(CATALOG_UPDATED, count);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('has the app read again once it is back, after it was lost', async () => {
    mount();
    await pass(2_000);
    expect(reads).toBe(0);
    open.close();
    await pass(10_000);
    expect(asked).toEqual(['first', 'first']);
    expect(reads).toBe(1);
  });

  it('has the app read again when it is back under a renewed sign-in', async () => {
    const renew = mount();
    await pass();
    status = 502;
    open.close();
    await pass(10_000);
    status = 200;
    await renew('second');
    await pass(2_000);
    expect(asked.at(-1)).toBe('second');
    expect(reads).toBe(1);
  });

  it('reads nothing again for a renewal that lost no stream', async () => {
    const renew = mount();
    await pass(2_000);
    await renew('second');
    await pass(10_000);
    expect(asked).toEqual(['first', 'second']);
    expect(reads).toBe(0);
  });

  it('keeps what a note asked for across a renewal', async () => {
    const renew = mount();
    await pass();
    note();
    await pass(100);
    await renew('second');
    await pass(2_000);
    expect(reads).toBe(1);
  });

  it('asks no more with a sign-in that has run out and is refused, until it is renewed', async () => {
    status = 401;
    sign.expired = true;
    const renew = mount();
    await pass(10 * 60_000);
    expect(asked).toEqual(['first']);
    status = 200;
    sign.expired = false;
    await renew('second');
    await pass(2_000);
    expect(asked).toEqual(['first', 'second']);
    expect(reads).toBe(1);
  });

  it('asks again, slowly, where a sign-in that still holds is refused', async () => {
    status = 401;
    mount();
    await pass(10 * 60_000);
    // 2, 4, 8 and 16 seconds apart, then every 30.
    expect(asked).toHaveLength(24);
    status = 200;
    await pass(40_000);
    expect(asked).toHaveLength(25);
    expect(reads).toBe(1);
  });
});
