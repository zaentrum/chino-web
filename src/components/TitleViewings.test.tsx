// A title's page says how many times it was watched, and when (change 6.C27),
// against a server the test answers.

import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pass, serve, type Answer } from '../test/server';
import { DetailPage } from './DetailPage';

vi.mock('react-oidc-context', () => import('../test/auth'));

const movie = { id: 'm1', type: 'movie', title: 'The Marzipan Barometer' };
const show = { id: 's1', type: 'series', title: 'Quibbleton Teapots' };
const episode = (id: string, n: number) => ({ id, type: 'episode', title: `Part ${n}`, season_number: 1, episode_number: n, duration_ms: 2_460_000 });

/** What the viewings route answers next; a test changes it. */
let viewings: Answer | undefined;
let item: typeof movie;

let episodes: object[];

function open(shown: typeof movie) {
  item = shown;
  const asked = serve((method, path) => {
    const [route] = path.split('?');
    if (route === `/api/v1/me/items/${item.id}/viewings`) return viewings;
    if (route === `/api/v1/items/${item.id}`) return { body: item };
    if (route === `/api/v1/series/${item.id}/episodes`) {
      return { body: { seasons: [{ season: 1, episodes }] } };
    }
    if (method !== 'GET' && route.endsWith('/watched')) return { status: 204 };
    return undefined;
  });
  return { asked, view: render(<DetailPage itemId={shown.id} />) };
}

/** The day question's own button, with Today chosen as it opens. */
const confirmDay = () => fireEvent.click(within(document.querySelector<HTMLElement>('[role="dialog"], dialog')!).getByRole('button', { name: 'mark as watched' }));
const reads = (asked: string[]) => asked.filter((a) => a.includes('/viewings'));
const text = () => document.body.textContent ?? '';

describe('a title page and its viewings', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    viewings = undefined;
    episodes = [episode('e1', 1), episode('e2', 2)];
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('6.C27: says how often a movie was watched and every day, newest first', async () => {
    const days = ['2026-11-05', '2026-03-01', '2025-12-31'];
    viewings = { body: { count: 3, days } };
    const { asked, view } = open(movie);
    await pass(100);
    expect(view.getByText('watched 3 times')).toBeTruthy();
    expect(view.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['5 nov 2026', '1 mar 2026', '31 dec 2025']);
    expect(reads(asked)).toEqual([`GET /api/v1/me/items/m1/viewings?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`]);
  });

  it('12.C4: names no subtitle language a movie has the foreign-language parts alone in', async () => {
    const { view } = open({
      ...movie,
      subtitles: [
        { id: 'a', lang: 'eng' },
        { id: 'b', lang: 'ger', forced: true },
        { id: 'c', lang: 'fre', label: 'French (Forced)' },
      ],
    } as typeof movie);
    await pass(100);
    expect(view.getByText('English')).toBeTruthy();
    expect(text()).not.toMatch(/German|French/);
  });

  it('6.C27: says nothing with no viewing', async () => {
    viewings = { body: { count: 0, days: [] } };
    const { asked } = open(movie);
    await pass(100);
    expect(reads(asked)).toHaveLength(1);
    expect(text()).not.toMatch(/watched (once|\d)/);
  });

  it('6.C27: says nothing, and no error, where the server has no such route', async () => {
    viewings = { status: 404 };
    const { asked, view } = open(movie);
    await pass(100);
    expect(reads(asked)).toHaveLength(1);
    expect(view.getByRole('heading', { name: movie.title })).toBeTruthy();
    expect(text()).not.toMatch(/watched (once|\d)|couldn't/);
  });

  it('6.C27: reads again after a mark, a mark again and an unmark', async () => {
    viewings = { body: { count: 0, days: [] } };
    const { asked, view } = open(movie);
    await pass(100);

    viewings = { body: { count: 1, days: ['2026-12-23'] } };
    fireEvent.click(view.getByRole('button', { name: 'mark as watched' }));
    confirmDay();
    await pass(100);
    expect(view.getByText('watched once')).toBeTruthy();

    viewings = { body: { count: 2, days: ['2026-12-23', '2026-12-23'] } };
    fireEvent.click(view.getByRole('button', { name: 'mark again' }));
    confirmDay();
    await pass(100);
    expect(view.getByText('watched 2 times')).toBeTruthy();

    // Taking the mark off keeps the viewings (16.C31).
    fireEvent.click(view.getByRole('button', { name: 'watched' }));
    await pass(100);
    expect(view.getByText('watched 2 times')).toBeTruthy();
    expect(reads(asked)).toHaveLength(4);
  });

  it('6.C27: says a show’s run-throughs, and each episode’s viewings under its length, from one request', async () => {
    viewings = {
      body: {
        count: 1,
        days: ['2026-10-02'],
        episodes: { e1: { count: 2, days: ['2026-11-05', '2026-10-01'] }, e2: { count: 0, days: [] } },
      },
    };
    const { asked, view } = open(show);
    await pass(100);
    expect(view.getByText('watched through once')).toBeTruthy();
    expect(view.getByText('2 oct 2026')).toBeTruthy();
    const first = view.getByRole('group', { name: 'S01E01 Part 1' }).parentElement!;
    expect(first.textContent).toMatch(/41m.*watched 2 times5 nov 20261 oct 2026/);
    const second = view.getByRole('group', { name: 'S01E02 Part 2' }).parentElement!;
    expect(second.textContent).not.toMatch(/watched/);
    expect(reads(asked)).toHaveLength(1);
  });

  it('6.C27: says an episode’s viewings where no run of the show is complete', async () => {
    viewings = { body: { count: 0, days: [], episodes: { e2: { count: 1, days: ['2026-11-05'] } } } };
    const { view } = open(show);
    await pass(100);
    expect(view.getByText('watched once')).toBeTruthy();
    expect(text()).not.toMatch(/watched through/);
  });

  it('6.C27: says a file’s viewings where only an episode it covers has them', async () => {
    episodes = [{ ...episode('e1', 1), covers: ['e2'], episodeEnd: 2 }, { ...episode('e2', 2), coveredBy: 'e1' }];
    viewings = { body: { count: 0, days: [], episodes: { e2: { count: 1, days: ['2026-11-05'] } } } };
    const { view } = open(show);
    await pass(100);
    expect(view.getByText('watched once')).toBeTruthy();
    expect(view.getByText('5 nov 2026')).toBeTruthy();
  });

  /** The lines of what a page or a row says, in the order it says them. */
  const said = (within: Element) =>
    Array.from(within.querySelectorAll('p, li'))
      .map((el) => el.textContent ?? '')
      .filter((t) => /^(watched |all accounts:|\d{1,2} [a-z]{3} \d{4}$)/.test(t));
  const row = (view: ReturnType<typeof open>['view'], name: string) => view.getByRole('group', { name }).parentElement!;

  it('6.C29: says all accounts’ number under this account’s line and above its days', async () => {
    viewings = { body: { count: 1, days: ['2026-11-05'], all_accounts: 5 } };
    open(movie);
    await pass(100);
    expect(said(document.body)).toEqual(['watched once', 'all accounts: 5 times', '5 nov 2026']);
  });

  it('6.C29: says it alone where this account has no viewing, "1 time" for one', async () => {
    viewings = { body: { count: 0, days: [], all_accounts: 1 } };
    open(movie);
    await pass(100);
    expect(said(document.body)).toEqual(['all accounts: 1 time']);
    expect(document.querySelector('ul li')).toBeNull();
  });

  it('6.C29: says nothing of all accounts without their number, as from an older server', async () => {
    viewings = { body: { count: 1, days: ['2026-11-05'] } };
    open(movie);
    await pass(100);
    expect(said(document.body)).toEqual(['watched once', '5 nov 2026']);
    expect(text()).not.toMatch(/all accounts/);
  });

  it.each([
    [1.5, 'all accounts: 1.5 times'],
    [1, 'all accounts: 1.0 times'],
    [0, 'all accounts: 0.0 times'],
  ])('6.C29: says a show’s number %s to one decimal', async (all_accounts, words) => {
    viewings = { body: { count: 0, days: [], episodes: {}, all_accounts, episodes_all_accounts: {} } };
    open(show);
    await pass(100);
    expect(said(document.body)).toEqual([words]);
  });

  it('6.C29: says each episode’s number in its row, also one this account never watched', async () => {
    episodes = [episode('e1', 1), episode('e2', 2), episode('e3', 3)];
    viewings = {
      body: {
        count: 1,
        days: ['2026-10-02'],
        episodes: { e1: { count: 2, days: ['2026-11-05', '2026-10-01'] } },
        all_accounts: 1,
        episodes_all_accounts: { e1: 2, e3: 1 },
      },
    };
    const { view } = open(show);
    await pass(100);
    expect(said(document.body).slice(0, 3)).toEqual(['watched through once', 'all accounts: 1.0 times', '2 oct 2026']);
    expect(said(row(view, 'S01E01 Part 1'))).toEqual(['watched 2 times', 'all accounts: 2 times', '5 nov 2026', '1 oct 2026']);
    expect(said(row(view, 'S01E02 Part 2'))).toEqual([]);
    expect(said(row(view, 'S01E03 Part 3'))).toEqual(['all accounts: 1 time']);
  });

  it('6.C29: says the highest number of a file’s episodes, not the first', async () => {
    episodes = [{ ...episode('e1', 1), covers: ['e2'], episodeEnd: 2 }, { ...episode('e2', 2), coveredBy: 'e1' }];
    viewings = {
      body: { count: 0, days: [], episodes: { e2: { count: 3, days: ['2026-11-05'] } }, episodes_all_accounts: { e1: 1, e2: 4 } },
    };
    open(show);
    await pass(100);
    expect(said(document.body)).toEqual(['watched 3 times', 'all accounts: 4 times', '5 nov 2026']);
  });

  it('6.C29: says a file’s number where only an episode it covers has one', async () => {
    episodes = [{ ...episode('e1', 1), covers: ['e2'], episodeEnd: 2 }, { ...episode('e2', 2), coveredBy: 'e1' }];
    viewings = { body: { count: 0, days: [], episodes_all_accounts: { e2: 3 } } };
    open(show);
    await pass(100);
    expect(said(document.body)).toEqual(['all accounts: 3 times']);
  });

  const MANY = ['2026-11-05', '2026-10-01', '2026-08-14', '2026-03-01', '2025-12-31'];
  const WORDS = ['5 nov 2026', '1 oct 2026', '14 aug 2026', '1 mar 2026', '31 dec 2025'];
  const listed = (within: Element) => Array.from(within.querySelectorAll('ul li')).map((li) => li.textContent);

  it('6.C30: a movie’s page shows the 3 newest days, then all of them in a box, then 3 again', async () => {
    viewings = { body: { count: 5, days: MANY } };
    const { view } = open(movie);
    await pass(100);
    expect(listed(document.body)).toEqual(WORDS.slice(0, 3));
    const more = view.getByRole('button', { name: 'and 2 more' });
    expect(more.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(more);
    expect(listed(document.body)).toEqual(WORDS);
    const box = view.getByRole('list', { name: 'watched 5 times' });
    expect(box.getAttribute('tabindex')).toBe('0');
    const less = view.getByRole('button', { name: 'show less' });
    expect(less).toBe(more);
    expect(less.getAttribute('aria-expanded')).toBe('true');
    expect(less.getAttribute('aria-controls')).toBe(box.id);

    fireEvent.click(less);
    expect(listed(document.body)).toEqual(WORDS.slice(0, 3));
    expect(view.getByRole('button', { name: 'and 2 more' })).toBeTruthy();
    expect(box.hasAttribute('tabindex')).toBe(false);
  });

  it('6.C30: a show’s page does the same with the days of its run-throughs, "and 1 more"', async () => {
    viewings = { body: { count: 4, days: MANY.slice(0, 4), episodes: {} } };
    const { view } = open(show);
    await pass(100);
    expect(listed(document.body)).toEqual(WORDS.slice(0, 3));
    fireEvent.click(view.getByRole('button', { name: 'and 1 more' }));
    expect(listed(view.getByRole('list', { name: 'watched through 4 times' }).parentElement!)).toEqual(WORDS.slice(0, 4));
  });

  it('6.C30: an episode row shows the 3 newest days and "and 2 more" as text alone', async () => {
    viewings = { body: { count: 0, days: [], episodes: { e1: { count: 5, days: MANY } } } };
    const { view } = open(show);
    await pass(100);
    const first = row(view, 'S01E01 Part 1');
    expect(listed(first)).toEqual(WORDS.slice(0, 3));
    const more = within(first as HTMLElement).getByText('and 2 more');
    expect(more.closest('button, a, [tabindex], [role="button"]')).toBeNull();
    expect(view.queryByRole('button', { name: /more$/ })).toBeNull();
  });

  it('6.C30: with 3 days nothing changes, on a page and in a row', async () => {
    viewings = { body: { count: 3, days: MANY.slice(0, 3), episodes: { e1: { count: 3, days: MANY.slice(0, 3) } } } };
    open(show);
    await pass(100);
    expect(listed(document.body)).toEqual([...WORDS.slice(0, 3), ...WORDS.slice(0, 3)]);
    expect(text()).not.toMatch(/and \d+ more|show less/);
    expect(document.querySelector('ul[tabindex]')).toBeNull();
  });
});
