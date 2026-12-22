// The cards zap gets as a person swipes, with the hook itself against a
// stand-in for chino-api: a person with few titles of their own, to whom the
// ready pool's feed names the same ones again.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pass, serve } from '../test/server';
import { useZapFeed } from './useZapFeed';

vi.mock('react-oidc-context', () => import('../test/auth'));

/** The person's titles: 20 movies, none watched, all ready. */
const MOVIES = Array.from({ length: 20 }, (_, i) => ({ id: `k${i}`, type: 'movie', title: `K ${i}` }));

/** chino-api, whose zap feed names the first `limit` of `pooled` every time. */
function api(pooled: typeof MOVIES) {
  return serve((_method, path) => {
    const url = new URL(path, 'http://chino.test');
    switch (url.pathname) {
      case '/api/v1/items':
        return { body: { items: url.searchParams.get('type') === 'movie' ? MOVIES : [] } };
      case '/api/v1/me/watched':
        return { body: { items: [] } };
      case '/api/v1/play/packaged-ids':
        return { body: { ids: MOVIES.map((m) => m.id) } };
      case '/api/v1/play/zap-feed':
        return { body: { items: pooled.slice(0, Number(url.searchParams.get('limit'))) } };
      default:
        return undefined;
    }
  });
}

/** Opens zap and swipes as ZapSection does, while a card follows the one
 *  shown: that one is marked shown and the queue topped up. */
async function swipeThrough() {
  const feed = renderHook(() => useZapFeed());
  await pass();
  const seen = [feed.result.current.queue[0].id];
  for (let swipes = 0; swipes < 100 && feed.result.current.queue.length >= 2; swipes++) {
    act(() => {
      feed.result.current.markShown(feed.result.current.queue[0].id);
      feed.result.current.refill();
    });
    await pass();
    seen.push(feed.result.current.queue[0].id);
  }
  return { seen, queue: feed.result.current.queue, empty: feed.result.current.empty };
}

describe('zap', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // One card as the first fill cannot be left, so no refill would come.
  it.each([
    ['the same eight cards every time', MOVIES.slice(0, 8)],
    ['the same one card every time', MOVIES.slice(0, 1)],
    ['no card', []],
  ])('comes to every title of theirs where the pool names %s', async (_name, pooled) => {
    const asked = api(pooled);
    const { seen, queue, empty } = await swipeThrough();
    expect(new Set(seen).size).toBe(MOVIES.length);
    // Each once; the last card stays, and zap is not said to be empty.
    expect(seen.length).toBe(MOVIES.length);
    expect(queue.length).toBe(1);
    expect(empty).toBe(false);
    expect(asked.some((a) => a.startsWith('GET /api/v1/play/zap-feed'))).toBe(true);
  });
});
