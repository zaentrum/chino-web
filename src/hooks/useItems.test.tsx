// The grid's paging and the filter bar's total (hooks/useItems.ts) in a DOM:
// what is asked of chino-api when a list is left and come back to.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pass, serve } from '../test/server';
import { usePagedItems, useViewTotal } from './useItems';

vi.mock('react-oidc-context', () => import('../test/auth'));

const TITLES = ['t1', 't2', 't3', 't4', 't5'].map((id) => ({ id, type: 'movie', title: id }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem() {}, removeItem() {} });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('a list come back to starts at its first page; one not left keeps its pages', async () => {
  const asked = serve((_, path) => {
    if (!path.startsWith('/api/v1/items?')) return undefined;
    const q = new URL(path, 'http://server').searchParams;
    const found = q.get('q') ? TITLES.slice(4) : TITLES;
    const from = Number(q.get('offset'));
    return { body: { items: found.slice(from, from + Number(q.get('limit'))) } };
  });
  const list = renderHook(({ q }) => usePagedItems('movie', 2, undefined, q), { initialProps: { q: '' } });
  const last = () => new URL(asked.filter((a) => a.includes('offset=')).at(-1)!.split(' ')[1], 'http://server');
  const ids = () => list.result.current.items.map((it) => it.id);
  await pass();
  act(() => list.result.current.loadMore());
  await pass();
  expect(ids()).toEqual(['t1', 't2', 't3', 't4']);

  // Drawn again with nothing changed: nothing is asked, the pages stay.
  const before = asked.length;
  list.rerender({ q: '' });
  await pass();
  expect(asked.length).toBe(before);
  expect(ids()).toEqual(['t1', 't2', 't3', 't4']);

  list.rerender({ q: 'five' });
  await pass();
  list.rerender({ q: '' });
  await pass();
  expect(last().searchParams.get('offset')).toBe('0');
  expect(ids()).toEqual(['t1', 't2']);
});

test('a total the server gave stays when asking again fails', async () => {
  let failing = false;
  serve((_, path) => {
    if (!path.startsWith('/api/v1/items?')) return undefined;
    return failing ? { status: 500 } : { body: { items: [], total: 5 } };
  });
  const total = renderHook(({ wanted }) => useViewTotal('movie', wanted), { initialProps: { wanted: true } });
  await pass();
  expect(total.result.current).toBe(5);
  failing = true;
  total.rerender({ wanted: false });
  total.rerender({ wanted: true });
  await pass();
  expect(total.result.current).toBe(5);
});
