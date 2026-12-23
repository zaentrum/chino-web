// The grids' paging (hooks/useItems.ts: usePagedItems) across a change of
// filter, in a DOM, against a stand-in chino-api.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pass, serve } from '../test/server';
import { usePagedItems, type BrowseFilter } from './useItems';

vi.mock('react-oidc-context', () => import('../test/auth'));

const titles = (prefix: string) => [1, 2, 3, 4, 5].map((i) => ({ id: `${prefix}${i}`, type: 'movie', title: `${prefix}${i}` }));
const ALL = titles('all');
const DRAMA = titles('drama');

const ONE: BrowseFilter = {};
const OTHER: BrowseFilter = { genre: 'drama' };

/** Pages of two. `hold` keeps back the next answer until it is released. */
function library() {
  const asked = serve((_method, path) => {
    if (!path.startsWith('/api/v1/items?')) return undefined;
    const q = new URLSearchParams(path.split('?')[1]);
    const from = Number(q.get('offset'));
    const found = q.get('genre') ? DRAMA : ALL;
    return { body: { items: found.slice(from, from + Number(q.get('limit'))) } };
  });
  const answer = globalThis.fetch;
  let gate: Promise<void> | null = null;
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const held = input.startsWith('/api/v1/items?') ? gate : null;
    if (held) gate = null;
    const response = await answer(input, init);
    await held;
    return response;
  });
  return {
    /** The pages asked for, "genre@offset", in the order asked. */
    pages: () =>
      asked
        .filter((a) => a.includes('/api/v1/items?'))
        .map((a) => new URLSearchParams(a.split('?')[1]))
        .map((q) => `${q.get('genre') ?? 'all'}@${q.get('offset')}`),
    hold: () => {
      let release!: () => void;
      gate = new Promise<void>((done) => (release = done));
      return release;
    },
  };
}

async function grid() {
  const hook = renderHook(({ filter }) => usePagedItems('movie', 2, filter), { initialProps: { filter: ONE } });
  await pass();
  return {
    ids: () => hook.result.current.items.map((it) => it.id),
    choose: async (filter: BrowseFilter) => {
      hook.rerender({ filter });
      await pass();
    },
    scroll: async () => {
      act(() => hook.result.current.loadMore());
      await pass();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('a filter switched back after scrolling starts at its first page, asked for once', async () => {
  const server = library();
  const list = await grid();
  await list.scroll();
  expect(list.ids()).toEqual(['all1', 'all2', 'all3', 'all4']);

  await list.choose(OTHER);
  await list.choose(ONE);
  expect(list.ids()).toEqual(['all1', 'all2']);
  expect(server.pages()).toEqual(['all@0', 'all@2', 'drama@0', 'all@0']);

  await list.scroll();
  expect(list.ids()).toEqual(['all1', 'all2', 'all3', 'all4']);
});

test('a page answered after its filter was left stays out, also once it is back', async () => {
  const server = library();
  const list = await grid();
  const late = server.hold();
  await list.scroll();

  await list.choose(OTHER);
  await list.choose(ONE);
  await act(async () => late());
  await pass();
  expect(list.ids()).toEqual(['all1', 'all2']);
  expect(server.pages()).toEqual(['all@0', 'all@2', 'drama@0', 'all@0']);
});

test('the answer of the filter before does not get into the list of the next', async () => {
  const server = library();
  const list = await grid();
  const late = server.hold();
  await list.scroll();

  await list.choose(OTHER);
  await act(async () => late());
  await pass();
  expect(list.ids()).toEqual(['drama1', 'drama2']);
});
