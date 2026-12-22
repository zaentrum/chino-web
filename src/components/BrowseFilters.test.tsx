// The filter bar of movies and shows in a DOM (docs/chino, browse 5.7; 5.C1):
// what it asks chino-api for, what it says to the screen reader, how it folds
// on a narrow bar, and what a server without the bar's filters gets.

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pass, serve } from '../test/server';

vi.mock('react-oidc-context', () => import('../test/auth'));

const TITLES = [
  { id: 't1', title: 'Night Ferry', genres: ['Drama'], year: 1975 },
  { id: 't2', title: 'Paper Harbour', genres: ['Comedy'], year: 1994 },
  { id: 't3', title: 'The Long Night', genres: ['Drama', 'Comedy'], year: 2021 },
  { id: 't4', title: 'Glass Orchard', genres: ['Animation'], year: 2021 },
];

/** The bar's width, as the browser would measure it. */
let width = 1200;

/** The list as chino-api answers it, filtered by what is asked; `total` only
 *  from a server that gives one. */
function list(path: string, total: boolean) {
  const q = new URL(path, 'http://server').searchParams;
  const genres = q.getAll('genre');
  const words = (q.get('title_contains') ?? '').toLowerCase();
  const found = TITLES.filter(
    (t) =>
      (!genres.length || t.genres.some((g) => genres.includes(g))) &&
      t.title.toLowerCase().includes(words) &&
      (!q.get('year_min') || t.year >= Number(q.get('year_min'))) &&
      (!q.get('year_max') || t.year <= Number(q.get('year_max'))),
  );
  const page = found.slice(0, Number(q.get('limit') ?? 50));
  return { items: page.map((t) => ({ ...t, type: q.get('type') })), ...(total ? { total: found.length } : {}) };
}

/** Movies or shows as the app draws them, on a server with the bar's filters
 *  (`full`) or one before it. */
async function view({ kind = 'movies' as 'movies' | 'shows', full = true, total = true } = {}) {
  const asked = serve((_, path) => {
    if (path === '/api/config') return { body: { features: full ? { browse_filters: true } : {} } };
    if (path === '/api/v1/genres') return { body: { genres: ['Animation', 'Comedy', 'Drama'] } };
    if (path.startsWith('/api/v1/items?')) return { body: list(path, total) };
    return undefined;
  });
  const { loadRuntimeConfig } = await import('../lib/runtimeConfig');
  const Section =
    kind === 'movies'
      ? (await import('./sections/MoviesSection')).MoviesSection
      : (await import('./sections/SeriesSection')).SeriesSection;
  await loadRuntimeConfig();
  render(<Section />);
  await pass();
  /** The last page of the grid that was asked for, as its parameters. */
  const last = () => asked.filter((a) => a.includes('offset=')).at(-1)!.split('?')[1];
  return { asked, last };
}

const bar = () => screen.getByRole('search', { name: 'filters' });
const count = () => bar().querySelector('[aria-live]')!.textContent;
const field = () => within(bar()).getByRole('searchbox') as HTMLInputElement;
const select = (name: string) => within(bar()).getByRole('combobox', { name }) as HTMLSelectElement;
const genresBox = () => within(bar()).getByRole('button', { name: /^genres/ });
const clearAll = () => within(bar()).getByRole('button', { name: 'clear all' }) as HTMLButtonElement;
const options = (name: string) => [...select(name).options].map((o) => o.textContent);

async function choose(name: string, value: string) {
  fireEvent.change(select(name), { target: { value } });
  await pass();
}

async function type(value: string) {
  fireEvent.change(field(), { target: { value } });
  await pass();
}

async function tick(genre: string) {
  if (genresBox().getAttribute('aria-expanded') !== 'true') fireEvent.click(genresBox());
  fireEvent.click(within(bar()).getByRole('checkbox', { name: genre }));
  await pass();
}

beforeEach(() => {
  width = 1200;
  vi.resetModules();
  vi.useFakeTimers();
  const storage = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    };
  };
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  // What jsdom has none of.
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private told: (entries: unknown[]) => void) {}
      observe() {
        this.told([{ contentRect: { width } }]);
      }
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('5.C1: the bar - search movies, genres, decade, then the sort; no rating, no lines of chips', async () => {
  const { last } = await view();
  expect(field().getAttribute('aria-label')).toBe('search movies');
  expect(field().placeholder).toBe('search movies');
  expect(genresBox().textContent).toBe('genres any');
  expect(options('decade')).toEqual(['all', '2020s', '2010s', '2000s', '1990s', '1980s', 'before 1980']);
  expect(options('sort')).toEqual(['title', 'newest added', 'rating', 'year (newest)']);
  // In the bar's order: the search, genres, decade, sort, then clear all.
  const controls = [...bar().querySelectorAll('input[type=search], .nc-multiselect__trigger, select, .nc-btn')];
  expect(controls).toEqual([field(), genresBox(), select('decade'), select('sort'), clearAll()]);
  expect(clearAll().disabled).toBe(true);
  expect(screen.queryByText(/^Rating$|8\.0\+|^Genre$|^Decade$/)).toBeNull();
  expect(last()).toBe('limit=48&offset=0&type=movie');
  // The count in the bar, and no line under the grid that says it again.
  expect(count()).toBe('4');
  expect(screen.queryByText(/in all\./)).toBeNull();
});

test('5.C1: several genres at once; "2 chosen", the count of what is left, clear genres', async () => {
  const { last } = await view();
  await tick('Animation');
  expect(genresBox().textContent).toBe('genres Animation');
  expect(last()).toContain('genre=Animation');
  expect(count()).toBe('1 of 4');
  await tick('Comedy');
  expect(genresBox().textContent).toBe('genres 2 chosen');
  expect(last()).toBe('limit=48&offset=0&type=movie&genre=Animation&genre=Comedy');
  expect(count()).toBe('3 of 4');
  fireEvent.click(within(bar()).getByRole('button', { name: 'clear genres' }));
  await pass();
  expect(last()).toBe('limit=48&offset=0&type=movie');
  expect(count()).toBe('4');
});

test('5.C1: the search filters with every key, and Esc empties it', async () => {
  const { last } = await view();
  await type('n');
  expect(last()).toContain('title_contains=n');
  await type('night');
  expect(last()).toContain('title_contains=night');
  expect(count()).toBe('2 of 4');
  expect(screen.getByText('The Long Night')).toBeTruthy();
  expect(screen.queryByText('Paper Harbour')).toBeNull();
  fireEvent.keyDown(field(), { key: 'Escape' });
  await pass();
  expect(field().value).toBe('');
  expect(last()).not.toContain('title_contains');
  expect(count()).toBe('4');
});

test('5.C1: decade with all first and before 1980; clear all empties the search, sets the filters back, leaves the sort', async () => {
  const { last } = await view();
  await choose('sort', 'newest');
  expect(last()).toContain('sort=newest');
  // An order is not a filter: nothing to clear, the count unchanged.
  expect(clearAll().disabled).toBe(true);
  expect(count()).toBe('4');
  await choose('decade', 'before 1980');
  expect(last()).toBe('limit=48&offset=0&type=movie&year_max=1979&sort=newest');
  expect(count()).toBe('1 of 4');
  await type('ferry');
  fireEvent.click(clearAll());
  await pass();
  expect(last()).toBe('limit=48&offset=0&type=movie&sort=newest');
  expect([field().value, select('decade').value, select('sort').value]).toEqual(['', '', 'newest']);
  expect(count()).toBe('4');
});

test('5.C1: narrower than 640, the filters, the sort and clear all fold behind "filters", which counts the filters alone', async () => {
  width = 358;
  const { last } = await view();
  const toggle = () => within(bar()).getByRole('button', { name: /^filters/ });
  expect(field()).toBeTruthy();
  expect(within(bar()).queryByRole('combobox')).toBeNull();
  expect(within(bar()).queryByRole('button', { name: 'clear all' })).toBeNull();
  expect(toggle().textContent).toBe('filters');
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  expect(count()).toBe('4');
  fireEvent.click(toggle());
  await choose('sort', 'year');
  await type('night');
  // The search and the sort don't count.
  expect(toggle().textContent).toBe('filters');
  await choose('decade', '2020s');
  // A screen reader hears "filters, 1 set".
  expect(within(bar()).getByRole('button', { name: /^filters ?, 1 set$/ })).toBeTruthy();
  await tick('Drama');
  expect(within(bar()).getByRole('button', { name: /^filters ?, 2 set$/ })).toBeTruthy();
  fireEvent.click(clearAll());
  await pass();
  expect(toggle().textContent).toBe('filters');
  expect(last()).toBe('limit=48&offset=0&type=movie&sort=year');
});

test('5.C1: shows ask for series and say "search shows"', async () => {
  const { last } = await view({ kind: 'shows' });
  expect(field().getAttribute('aria-label')).toBe('search shows');
  expect(last()).toContain('type=series');
});

test("5.C1: a server without the bar's filters - no search, one genre at a time", async () => {
  const { last } = await view({ full: false });
  expect(within(bar()).queryByRole('searchbox')).toBeNull();
  expect(within(bar()).queryByRole('button', { name: /^genres/ })).toBeNull();
  expect(options('genres')).toEqual(['any', 'Animation', 'Comedy', 'Drama']);
  await choose('genres', 'Drama');
  await choose('genres', 'Comedy');
  expect(last()).toBe('limit=48&offset=0&type=movie&genre=Comedy');
  expect(count()).toBe('2 of 4');
  await choose('decade', '1990s');
  expect(last()).toContain('year_min=1990&year_max=1999');
  fireEvent.click(clearAll());
  await pass();
  expect(last()).toBe('limit=48&offset=0&type=movie');
});

test('5.C1: a server that gives no total has no count in the bar, and keeps the line under the grid', async () => {
  await view({ full: false, total: false });
  expect(count()).toBe('');
  expect(screen.getByText('4 movies in all.')).toBeTruthy();
});
