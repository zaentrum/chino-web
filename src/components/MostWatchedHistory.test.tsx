// The watch history's most watched (docs/chino, settings, change 16.C32), on
// the page in a DOM, against a stand-in chino-api.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pass, serve } from '../test/server';

vi.mock('react-oidc-context', () => import('../test/auth'));
vi.mock('./chino/ChinoApp', () => ({ ChinoApp: ({ page }: { page: { body: unknown } }) => page.body }));

// Imported before the tests: transforming the page's modules the first time
// takes seconds on a busy machine, and no test's time is for that.
await import('./WatchHistoryPage');

const ON = { history_most_watched: true };

/** The list's end comes into view. */
let atEnd: (entries: { isIntersecting: boolean }[]) => void;

const movie = (i: number) => ({
  id: `m${i}`,
  type: 'movie',
  title: `Paper Lantern ${i}`,
  year: 2001,
  times_watched: i === 0 ? 3 : 1,
  poster_url: '/p.png',
  last_watched_at: '2026-11-05T21:00:00+01:00',
});
const show = { id: 's1', type: 'series', title: 'Tin Harbour', year: 2019, times_watched: 1.5, poster_url: '/p.png', last_watched_at: '2026-01-02T00:10:00+01:00' };

async function view(features: object, answer: (q: URLSearchParams) => { status?: number; body?: unknown }) {
  const asked = serve((_method, path) => {
    if (path === '/api/config') return { body: { features } };
    if (path.startsWith('/api/v1/me/viewings/months')) return { body: { months: [] } };
    if (path.startsWith('/api/v1/me/viewings/most-watched?')) return answer(new URLSearchParams(path.split('?')[1]));
    return undefined;
  });
  const { loadRuntimeConfig } = await import('../lib/runtimeConfig');
  const { WatchHistoryRoute } = await import('./WatchHistoryPage');
  await loadRuntimeConfig();
  render(<WatchHistoryRoute />);
  await pass();
  return asked;
}

// Buttons by their text and rows as the page's links: a search by role reads
// every element's styles, too slow on a page of 60 rows.
async function press(name: string) {
  fireEvent.click(screen.getByText(name, { selector: 'button' }));
  await pass();
}

const pressed = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent);
const rows = () => Array.from(document.querySelectorAll('a[href]'), (a) => a.textContent);
const last = (asked: string[]) => new URLSearchParams(asked.filter((a) => a.includes('/most-watched?')).at(-1)?.split('?')[1]);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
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

test('16.C32: by date when the page opens; most watched lists each title with its number and last day', async () => {
  const asked = await view(ON, () => ({ body: { count: 2, items: [movie(0), show] } }));
  expect(pressed()).toEqual(['by date', 'all']);
  expect(asked.some((a) => a.includes('most-watched'))).toBe(false);
  await press('most watched');
  expect(pressed()).toEqual(['most watched', 'all', 'all time']);
  const q = last(asked);
  expect([q.get('period'), q.get('kind'), q.get('offset')]).toEqual(['all_time', 'all', '0']);
  expect(q.get('tz')).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  expect(rows()).toEqual(['Paper Lantern 020013 timeslast 5 nov 2026', 'Tin Harbour20191.5 timeslast 2 jan 2026']);
  expect(screen.getAllByRole('link')[1].getAttribute('href')).toMatch(/\/i\/s1$/);
  await press('by date');
  expect(rows()).toEqual([]);
  expect(screen.getByText('nothing watched yet')).toBeTruthy();
});

test('16.C32: the period and the choice are asked for, and one with nothing says so', async () => {
  const asked = await view(ON, (q) => ({
    body: q.get('period') === 'last_year' ? { count: 0, items: [] } : { count: 1, items: [show] },
  }));
  await press('most watched');
  await press('shows');
  await press('this year');
  expect([last(asked).get('period'), last(asked).get('kind')]).toEqual(['this_year', 'shows']);
  await press('last year');
  expect(last(asked).get('period')).toBe('last_year');
  expect(screen.getByText('nothing matches this choice')).toBeTruthy();
  expect(rows()).toEqual([]);
});

test('16.C32: the list loads in pages, and a page that failed keeps what is there', async () => {
  let fail = true;
  const all = Array.from({ length: 61 }, (_, i) => movie(i));
  const asked = await view(ON, (q) => {
    const offset = Number(q.get('offset'));
    if (offset > 0 && fail) return { status: 500 };
    return { body: { count: all.length, items: all.slice(offset, offset + Number(q.get('limit'))) } };
  });
  await press('most watched');
  expect(rows()).toHaveLength(60);
  await act(async () => atEnd([{ isIntersecting: true }]));
  await pass();
  expect(last(asked).get('offset')).toBe('60');
  expect(rows()).toHaveLength(60);
  expect(screen.getByText("couldn't load your watch history")).toBeTruthy();
  fail = false;
  await press('try again');
  expect(rows()).toHaveLength(61);
});

test('16.C32: switching away from a paged list and back starts it at the top again', async () => {
  const all = Array.from({ length: 61 }, (_, i) => movie(i));
  const asked = await view(ON, (q) => {
    const offset = Number(q.get('offset'));
    return { body: { count: all.length, items: all.slice(offset, offset + Number(q.get('limit'))) } };
  });
  await press('most watched');
  for (const [away, back] of [['this year', 'all time'], ['movies', 'all'], ['shows', 'all']]) {
    await act(async () => atEnd([{ isIntersecting: true }]));
    await pass();
    expect(rows()).toHaveLength(61);
    await press(away);
    await press(back);
    expect(last(asked).get('offset')).toBe('0');
    expect(rows()).toHaveLength(60);
    expect(rows()[0]).toContain('Paper Lantern 0');
  }
});

test('16.C32: a server without features.history_most_watched is offered no such view', async () => {
  await view({ most_watched: true }, () => ({ status: 501 }));
  expect(screen.queryByRole('button', { name: 'most watched' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'by date' })).toBeNull();
});
