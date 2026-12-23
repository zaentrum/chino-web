// Marking a whole show marks its episodes (change 6.C28): the page shows what
// the server then answers, against a server the test answers.

import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pass, serve } from '../test/server';
import { DetailPage } from './DetailPage';
import { HomeSection } from './sections/HomeSection';

vi.mock('react-oidc-context', () => import('../test/auth'));

const show = { id: 's1', type: 'series', title: 'Quibbleton Teapots' };
/** Whether the server holds the show and its episode as watched. */
let marked: boolean;
/** What it answers a mark or an unmark; a refusal writes nothing. */
let status: number;

const stamp = () => (marked ? '2026-12-23T10:00:00Z' : null);
const item = () => ({ ...show, watched_at: stamp() });
const episode = () => ({ id: 'e1', type: 'episode', title: 'Part One', season_number: 1, episode_number: 1, duration_ms: 2_400_000, watched_at: stamp() });
const resumed = () => ({ ...episode(), position_sec: 600, duration_sec: 2400, series_title: show.title });

function server() {
  return serve((method, path) => {
    const [route, query = ''] = path.split('?');
    // The show's mark is its episode's too; the row's own is the episode's.
    if (method !== 'GET' && /^\/api\/v1\/me\/items\/(s1|e1)\/watched$/.test(route)) {
      if (status < 300) marked = method === 'POST';
      return { status };
    }
    if (route === '/api/v1/items/s1') return { body: item() };
    if (route === '/api/v1/series/s1/episodes') return { body: { seasons: [{ season: 1, episodes: [episode()] }] } };
    if (route === '/api/v1/me/continue-watching') return { body: { items: marked ? [] : [resumed()] } };
    if (route === '/api/v1/items' && query.includes('type=series')) return { body: { source: 'katalog', items: [item()] } };
    if (route === '/api/v1/items') return { body: { source: 'katalog', items: [] } };
    return undefined;
  });
}

const button = (scope: HTMLElement, name: string) => within(scope).queryByRole('button', { name });
const confirmDay = async () => {
  fireEvent.click(within(document.querySelector<HTMLElement>('[role="dialog"], dialog')!).getByRole('button', { name: 'mark as watched' }));
  await pass(100);
};

describe('6.C28: a show’s mark', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    marked = false;
    status = 204;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function titlePage() {
    const asked = server();
    const view = render(<DetailPage itemId="s1" />);
    await pass(100);
    const row = () => view.getByRole('group', { name: 'S01E01 Part One' });
    // The show's own control: the first of its name outside the row.
    const own = (name: string) => view.queryAllByRole('button', { name }).find((b) => !row().contains(b));
    return { asked, view, row, own };
  }

  it('6.C28: the title page’s mark, mark again and unmark show on the episode row and Play', async () => {
    const { asked, view, row, own } = await titlePage();
    expect(view.queryByText(/Resume · /)).not.toBeNull();

    fireEvent.click(own('mark as watched')!);
    await confirmDay();
    expect(button(row(), 'watched')).not.toBeNull();
    expect(view.queryByText(/Resume · /)).toBeNull();
    expect(view.queryByRole('button', { name: /resume S01E01/ })).toBeNull();

    const before = asked.filter((a) => a.includes('/episodes')).length;
    fireEvent.click(own('mark again')!);
    await confirmDay();
    expect(asked.filter((a) => a.includes('/episodes')).length).toBe(before + 1);

    fireEvent.click(own('watched')!);
    await pass(100);
    expect(button(row(), 'mark as watched')).not.toBeNull();
    expect(view.queryByText(/Resume · /)).not.toBeNull();
  });

  it('6.C28: a show’s mark takes over a row unmarked by hand before it', async () => {
    marked = true;
    const { row, own } = await titlePage();
    fireEvent.click(button(row(), 'watched')!);
    await pass(100);
    expect(button(row(), 'mark as watched')).not.toBeNull();
    fireEvent.click(own('mark again')!);
    await confirmDay();
    expect(button(row(), 'watched')).not.toBeNull();
  });

  it('6.C28: a failed mark or unmark of a show leaves it as it was', async () => {
    const { own, row } = await titlePage();
    status = 502;
    fireEvent.click(own('mark as watched')!);
    await confirmDay();
    expect(own('mark as watched')).toBeDefined();
    expect(own('watched')).toBeUndefined();
    expect(button(row(), 'mark as watched')).not.toBeNull();

    status = 204;
    fireEvent.click(own('mark as watched')!);
    await confirmDay();
    status = 502;
    fireEvent.click(own('watched')!);
    await pass(100);
    expect(own('watched')).toBeDefined();
  });

  /** Holds the answers to `match` until released, as the server's `answer`
   *  was when asked; an aborted request rejects, as fetch's does. */
  function hold(match: (method: string, url: string) => boolean) {
    const inner = globalThis.fetch;
    const held: (() => void)[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = inner(url, init);
      if (!match(init?.method ?? 'GET', url)) return answer;
      const got = await answer;
      await new Promise<void>((release, reject) => {
        held.push(release);
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
      return got;
    });
    return { held, release: async () => { held.splice(0).forEach((r) => r()); await pass(100); } };
  }
  const changed = async () => {
    window.dispatchEvent(new CustomEvent('chino:flag-changed', { detail: { kind: 'watched' } }));
    await pass(100);
  };

  it('6.C28: a Continue Watching read that a newer one takes over leaves the rows', async () => {
    const { view } = await homeCard();
    const reads = hold((_, url) => url === '/api/v1/me/continue-watching');
    await changed();
    await changed();
    expect(reads.held).toHaveLength(2);
    expect(view.queryByText(/S01E01 · /)).not.toBeNull();
  });

  it('6.C28: a Continue Watching read that fails after a mark leaves the rows', async () => {
    const { view } = await homeCard();
    const inner = globalThis.fetch;
    let failed = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url !== '/api/v1/me/continue-watching') return inner(url, init);
      failed += 1;
      if (failed > 1) throw new TypeError('lost');
      return { ok: false, status: 503, json: async () => ({}) };
    });
    await changed();
    expect(view.queryByText(/S01E01 · /)).not.toBeNull();
    await changed();
    expect(failed).toBe(2);
    expect(view.queryByText(/S01E01 · /)).not.toBeNull();
  });

  it('6.C28: reading the episodes again after a mark leaves Play naming the episode', async () => {
    const { view, own } = await titlePage();
    const reads = hold((_, url) => url === '/api/v1/series/s1/episodes');
    fireEvent.click(own('mark as watched')!);
    await confirmDay();
    expect(reads.held).toHaveLength(1);
    expect(view.queryByRole('button', { name: 'play' })).toBeNull();
    expect(view.queryByRole('button', { name: /S01E01$/ })).not.toBeNull();
  });

  it('6.C28: a row marked and at once unmarked does not flash its check back', async () => {
    const { row } = await titlePage();
    const reads = hold((_, url) => url === '/api/v1/series/s1/episodes');
    fireEvent.click(button(row(), 'mark as watched')!);
    await confirmDay();
    const unmark = hold((method) => method === 'DELETE');
    fireEvent.click(button(row(), 'watched')!);
    await pass(100);
    // The read the mark asked for answers while the unmark is on its way.
    await reads.release();
    expect(button(row(), 'mark as watched')).not.toBeNull();
    await unmark.release();
    await reads.release();
    expect(button(row(), 'mark as watched')).not.toBeNull();
  });

  async function homeCard() {
    server();
    const view = render(<HomeSection />);
    await pass(100);
    // The show's card under "recently added", not the episode's in Continue Watching.
    const press = async (name: string) => {
      const menus = view.getAllByRole('button', { name: `More for ${show.title}` });
      fireEvent.click(menus[menus.length - 1]);
      fireEvent.click(view.getByRole('menuitem', { name }));
      await pass(100);
    };
    return { view, press };
  }

  it('6.C28: a show marked from its card’s menu leaves Continue Watching at once', async () => {
    const { view, press } = await homeCard();
    expect(view.queryByText(/S01E01 · /)).not.toBeNull();
    await press('mark as watched');
    expect(view.queryByText(/S01E01 · /)).toBeNull();
  });

  it('6.C28: a failed mark from a card’s menu keeps the card, unmarked', async () => {
    status = 502;
    const { view, press } = await homeCard();
    const cards = () => view.getAllByRole('button', { name: `More for ${show.title}` }).length;
    const before = cards();
    await press('mark as watched');
    expect(cards()).toBe(before);
    expect(view.queryByText(/S01E01 · /)).not.toBeNull();
  });
});
