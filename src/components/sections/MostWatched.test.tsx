// The sorts most watched by me and most watched here on movies and shows
// (docs/chino, change 5.C23), in a DOM, against a stand-in chino-api.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pass, serve } from '../../test/server';

vi.mock('react-oidc-context', () => import('../../test/auth'));

const SORTS = ['most watched by me', 'most watched here'];

/** The grid's end comes into view: the observer of the page on screen. */
let atEnd: (entries: { isIntersecting: boolean }[]) => void;

async function view(type: 'movie' | 'series', features: object, times: number[]) {
  const asked = serve((_method, path) => {
    if (path === '/api/config') return { body: { features } };
    if (path === '/api/v1/genres') return { body: { genres: ['Drama'] } };
    if (path.startsWith('/api/v1/items?')) {
      const offset = Number(new URLSearchParams(path.split('?')[1]).get('offset'));
      return {
        body: { items: times.slice(offset, offset + 48).map((n, i) => ({ id: `t${offset + i}`, type, title: `Made-up ${offset + i}`, times_watched: n })) },
      };
    }
    return undefined;
  });
  const { loadRuntimeConfig } = await import('../../lib/runtimeConfig');
  const section = type === 'movie' ? (await import('./MoviesSection')).MoviesSection : (await import('./SeriesSection')).SeriesSection;
  await loadRuntimeConfig();
  const Section = section;
  render(<Section />);
  await pass();
  return asked;
}

async function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  await pass();
}

const lines = () => screen.queryAllByText(/^[\d.]+ times?$/).map((e) => e.textContent);
const lastList = (asked: string[]) => asked.filter((a) => a.startsWith('GET /api/v1/items?')).at(-1);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(seen: typeof atEnd) {
        atEnd = seen;
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('5.C23: movies are asked for in each order, and only then do the cards say their number', async () => {
  const asked = await view('movie', { most_watched: true }, [3, 1, 0]);
  expect(lines()).toEqual([]);
  await press(SORTS[0]);
  expect(lastList(asked)).toContain('sort=watched_by_me');
  expect(lines()).toEqual(['3 times', '1 time', '0 times']);
  await press(SORTS[1]);
  expect(lastList(asked)).toContain('sort=watched_here');
  expect(lines()).toEqual(['3 times', '1 time', '0 times']);
  await press('Title');
  expect(lines()).toEqual([]);
});

test("5.C23: a show's card says the average to one decimal", async () => {
  const asked = await view('series', { most_watched: true }, [1.5, 1, 0]);
  await press(SORTS[1]);
  expect(lastList(asked)).toContain('type=series&sort=watched_here');
  expect(lines()).toEqual(['1.5 times', '1.0 times', '0.0 times']);
});

test('5.C23: a server without features.most_watched is offered neither sort', async () => {
  await view('movie', {}, [3]);
  for (const name of SORTS) expect(screen.queryByRole('button', { name })).toBeNull();
});

test('5.C23: the next page is asked for in the same order, and its cards say their number', async () => {
  const asked = await view('movie', { most_watched: true }, Array.from({ length: 50 }, (_, i) => 50 - i));
  await press(SORTS[0]);
  await act(async () => atEnd([{ isIntersecting: true }]));
  await pass();
  expect(lastList(asked)).toContain('offset=48&type=movie&sort=watched_by_me');
  expect(lines()).toHaveLength(50);
  expect(lines().slice(-2)).toEqual(['2 times', '1 time']);
});

test('5.C23: a filter keeps the order and the numbers; clear filters goes back to title, without numbers', async () => {
  const asked = await view('movie', { most_watched: true }, [3, 1]);
  await press(SORTS[1]);
  await press('Drama');
  await press('2010s');
  expect(lastList(asked)).toContain('genre=Drama&year_min=2010&year_max=2019&sort=watched_here');
  expect(lines()).toEqual(['3 times', '1 time']);
  await press('Clear filters');
  expect(lastList(asked)).toBe('GET /api/v1/items?limit=48&offset=0&type=movie');
  expect(lines()).toEqual([]);
});
