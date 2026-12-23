// A mark or unmark the server refused is not shown as set or taken off (issue
// 86): the title page, the cards and the episode rows, against a server the
// test answers.

import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pass, serve } from '../test/server';
import { DetailPage } from './DetailPage';
import { MediaCard } from './MediaCard';

vi.mock('react-oidc-context', () => import('../test/auth'));

const STAMP = '2026-12-23T10:00:00Z';
const title = 'Quibbleton Teapots';

/** What a mark or an unmark is answered; a refusal writes nothing. */
let status: number;

const writes = (method: string, path: string) => method !== 'GET' && path.split('?')[0].endsWith('/watched');

/** Holds the answers to marks and unmarks, to release one by one. */
function holdWrites() {
  const inner = globalThis.fetch;
  const held: (() => void)[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const answer = inner(url, init);
    if (!writes(init?.method ?? 'GET', url)) return answer;
    const got = await answer;
    await new Promise<void>((release) => held.push(release));
    return got;
  });
  return {
    held,
    /** Answers the held one at `index`, the oldest first. */
    release: async (index = 0) => {
      held.splice(index, 1)[0]();
      await pass(100);
    },
  };
}

const confirmDay = async () => {
  fireEvent.click(within(document.querySelector<HTMLElement>('[role="dialog"], dialog')!).getByRole('button', { name: 'mark as watched' }));
  await pass(100);
};

beforeEach(() => {
  vi.useFakeTimers();
  status = 502;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('issue-86: a film’s title page', () => {
  async function page(watched: boolean) {
    serve((method, path) => {
      if (writes(method, path)) return { status };
      if (path === '/api/v1/items/m1') return { body: { id: 'm1', type: 'movie', title, watched_at: watched ? STAMP : null } };
      return undefined;
    });
    const view = render(<DetailPage itemId="m1" />);
    await pass(100);
    const press = async (name: string) => {
      fireEvent.click(view.getByRole('button', { name }));
      await pass(100);
    };
    const shows = (name: string) => view.queryByRole('button', { name }) !== null;
    return { press, shows };
  }

  it('issue-86: a refused unmark leaves the film watched', async () => {
    const { press, shows } = await page(true);
    await press('watched');
    expect(shows('watched')).toBe(true);
  });

  it('issue-86: a refused mark leaves the film unwatched', async () => {
    const { press, shows } = await page(false);
    await press('mark as watched');
    await confirmDay();
    expect(shows('mark as watched')).toBe(true);
    expect(shows('watched')).toBe(false);
  });
});

describe('issue-86: a card that is not a show', () => {
  async function card(watched: boolean, drop = false) {
    serve((method, path) => (writes(method, path) ? { status } : undefined));
    const view = render(<MediaCard id="m1" type="movie" title={title} image="" watchedAt={watched ? STAMP : null} dropWhenWatched={drop} />);
    await pass(100);
    const open = () => fireEvent.click(view.getByRole('button', { name: `More for ${title}` }));
    const press = async (name: string) => {
      open();
      fireEvent.click(view.getByRole('menuitem', { name }));
      await pass(100);
    };
    const mark = () => view.queryByRole('img', { name: /watched/i });
    return { view, press, mark };
  }

  it('issue-86: a refused unmark leaves the card watched', async () => {
    const { press, mark } = await card(true);
    await press('watched');
    expect(mark()).not.toBeNull();
  });

  it('issue-86: a refused mark leaves the card unwatched', async () => {
    const { press, mark } = await card(false);
    await press('mark as watched');
    expect(mark()).toBeNull();
  });

  it('issue-86: a refused mark keeps a card that leaves once watched', async () => {
    const { view, press } = await card(false, true);
    await press('mark as watched');
    expect(view.queryByRole('button', { name: `More for ${title}` })).not.toBeNull();
  });

  it('issue-86: an unmark that never reaches the server leaves the card watched', async () => {
    const { press, mark } = await card(true);
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('lost');
    });
    await press('watched');
    expect(mark()).not.toBeNull();
  });

  it.each([true, false])('issue-86: two quick presses, both refused, show what the server has (watched: %s)', async (watched) => {
    const { press, mark } = await card(watched);
    const answers = holdWrites();
    await press(watched ? 'watched' : 'mark as watched');
    await press(watched ? 'mark as watched' : 'watched');
    await answers.release();
    await answers.release();
    expect(mark() !== null).toBe(watched);
  });

  it('issue-86: an accepted unmark stays when the mark after it is refused', async () => {
    const { press, mark } = await card(true);
    const answers = holdWrites();
    status = 204;
    await press('watched');
    status = 502;
    await press('mark as watched');
    await answers.release();
    await answers.release();
    expect(mark()).toBeNull();
  });
});

describe('issue-86: presses answered while others are on their way', () => {
  async function card(type: 'movie' | 'series', watched: boolean, drop = false) {
    serve((method, path) => (writes(method, path) ? { status } : undefined));
    const view = render(<MediaCard id="m1" type={type} title={title} image="" watchedAt={watched ? STAMP : null} dropWhenWatched={drop} />);
    await pass(100);
    const answers = holdWrites();
    const press = async (name: string) => {
      fireEvent.click(view.getByRole('button', { name: `More for ${title}` }));
      fireEvent.click(view.getByRole('menuitem', { name }));
      await pass(100);
    };
    const mark = () => view.queryByRole('img', { name: /watched/i });
    const there = () => view.queryByRole('button', { name: `More for ${title}` }) !== null;
    return { answers, press, mark, there };
  }

  it('issue-86: a show’s card leaves once the first of two marks is taken', async () => {
    status = 204;
    const { answers, press, there } = await card('series', false, true);
    await press('mark as watched');
    await press('mark as watched');
    expect(there()).toBe(true);
    await answers.release();
    expect(there()).toBe(false);
  });

  it('issue-86: a refused mark stops showing while the unmark before it is on its way', async () => {
    const { answers, press, mark } = await card('movie', true);
    await press('watched');
    await press('mark as watched');
    await answers.release(1);
    expect(mark()).toBeNull();
  });

  it('issue-86: a taken mark shows while the unmark before it is on its way', async () => {
    status = 204;
    const { answers, press, mark } = await card('movie', true);
    await press('watched');
    await press('mark as watched');
    await answers.release(1);
    expect(mark()).not.toBeNull();
  });

  it('issue-86: an unmark answered after the mark that followed it does not undo it', async () => {
    status = 204;
    const { answers, press, mark } = await card('movie', true);
    await press('watched');
    await press('mark as watched');
    await answers.release(1);
    await answers.release();
    expect(mark()).not.toBeNull();
  });

  it('issue-86: a press answered after the page shows another title leaves that one', async () => {
    status = 204;
    serve((method, path) => {
      if (writes(method, path)) return { status };
      const id = /^\/api\/v1\/items\/(m1|m2)$/.exec(path)?.[1];
      return id ? { body: { id, type: 'movie', title, watched_at: STAMP } } : undefined;
    });
    const view = render(<DetailPage itemId="m1" />);
    await pass(100);
    const answers = holdWrites();
    fireEvent.click(view.getByRole('button', { name: 'watched' }));
    await pass(100);
    view.rerender(<DetailPage itemId="m2" />);
    await pass(100);
    expect(view.queryByRole('button', { name: 'watched' })).not.toBeNull();
    await answers.release();
    expect(view.queryByRole('button', { name: 'watched' })).not.toBeNull();
  });

  it('issue-86: a refused press after a new read shows what that read said', async () => {
    status = 204;
    let watched = true;
    serve((method, path) => {
      if (writes(method, path)) return { status };
      if (path === '/api/v1/items/s1') return { body: { id: 's1', type: 'series', title } };
      if (path === '/api/v1/series/s1/episodes') {
        const episode = { id: 'e1', type: 'episode', title: 'Part One', season_number: 1, episode_number: 1, watched_at: watched ? STAMP : null };
        return { body: { seasons: [{ season: 1, episodes: [episode] }] } };
      }
      return undefined;
    });
    const view = render(<DetailPage itemId="s1" />);
    await pass(100);
    const row = () => within(view.getByRole('group', { name: 'S01E01 Part One' }));
    const press = async () => {
      fireEvent.click(row().getByRole('button', { name: 'watched' }));
      await pass(100);
    };
    watched = false;
    await press();
    // Marked again elsewhere, and read again.
    watched = true;
    window.dispatchEvent(new CustomEvent('chino:flag-changed', { detail: { kind: 'watched' } }));
    await pass(100);
    expect(row().queryByRole('button', { name: 'watched' })).not.toBeNull();
    status = 502;
    await press();
    expect(row().queryByRole('button', { name: 'watched' })).not.toBeNull();
  });
});

describe('issue-86: an episode row', () => {
  async function row(watched: boolean) {
    let lost = false;
    serve((method, path) => {
      if (writes(method, path)) return { status };
      if (path === '/api/v1/items/s1') return { body: { id: 's1', type: 'series', title } };
      if (path === '/api/v1/series/s1/episodes') {
        // The read after the press fails too.
        if (lost) return { status: 502 };
        const episode = { id: 'e1', type: 'episode', title: 'Part One', season_number: 1, episode_number: 1, watched_at: watched ? STAMP : null };
        return { body: { seasons: [{ season: 1, episodes: [episode] }] } };
      }
      return undefined;
    });
    const view = render(<DetailPage itemId="s1" />);
    await pass(100);
    lost = true;
    const scope = () => within(view.getByRole('group', { name: 'S01E01 Part One' }));
    const press = async (name: string) => {
      fireEvent.click(scope().getByRole('button', { name }));
      await pass(100);
    };
    const shows = (name: string) => scope().queryByRole('button', { name }) !== null;
    return { press, shows };
  }

  it('issue-86: a refused unmark leaves the episode watched when the read after it fails', async () => {
    const { press, shows } = await row(true);
    await press('watched');
    expect(shows('watched')).toBe(true);
  });

  it('issue-86: a refused mark leaves the episode unwatched', async () => {
    const { press, shows } = await row(false);
    await press('mark as watched');
    await confirmDay();
    expect(shows('mark as watched')).toBe(true);
  });
});
