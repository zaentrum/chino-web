// Every card of a title shows the same pressed watched mark (issue 90): cards
// side by side, against a server the test answers.

import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markClock, type MarkRead } from '../hooks/useWatchedToggle';
import { pass, serve } from '../test/server';
import { MediaCard } from './MediaCard';

vi.mock('react-oidc-context', () => import('../test/auth'));

const STAMP = '2026-12-23T10:00:00Z';
const title = 'Quibbleton Teapots';

/** What a mark or an unmark is answered; a refusal writes nothing. */
let status: number;

/** Holds the answers to marks and unmarks until released. */
function holdWrites() {
  const inner = globalThis.fetch;
  const held: (() => void)[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const answer = inner(url, init);
    if ((init?.method ?? 'GET') === 'GET') return answer;
    const got = await answer;
    await new Promise<void>((release) => held.push(release));
    return got;
  });
  return async () => {
    held.splice(0).forEach((r) => r());
    await pass(100);
  };
}

interface Card {
  id?: string;
  type?: 'movie' | 'series';
  watched?: boolean;
  read?: MarkRead;
  drop?: boolean;
}

const card = ({ id = 'm1', type = 'movie', watched = false, read, drop }: Card = {}) => (
  <MediaCard id={id} type={type} title={title} image="" watchedAt={watched ? STAMP : null} read={read} dropWhenWatched={drop} />
);

/** The cards, each in a place of its own, and what each shows. */
async function cards(...all: Card[]) {
  const tree = (list: Card[]) => (
    <>
      {list.map((c, i) => (
        <div key={i} data-testid={`card-${i}`}>
          {card(c)}
        </div>
      ))}
    </>
  );
  const view = render(tree(all));
  await pass(100);
  const at = (i: number) => within(view.getByTestId(`card-${i}`));
  return {
    press: async (i: number, name: 'watched' | 'mark as watched') => {
      fireEvent.click(at(i).getByRole('button', { name: `More for ${title}` }));
      fireEvent.click(at(i).getByRole('menuitem', { name }));
      await pass(100);
    },
    marked: (i: number) => at(i).queryByRole('img', { name: /watched/i }) !== null,
    there: (i: number) => at(i).queryByRole('button', { name: `More for ${title}` }) !== null,
    show: async (...list: Card[]) => {
      view.rerender(tree(list));
      await pass(100);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  status = 204;
  serve((method) => (method === 'GET' ? undefined : { status }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('issue-90: two cards of a title', () => {
  it('issue-90: a mark pressed on one is on the other', async () => {
    const { press, marked } = await cards({}, {});
    await press(0, 'mark as watched');
    expect(marked(0)).toBe(true);
    expect(marked(1)).toBe(true);
  });

  it('issue-90: a mark taken off on one is off the other', async () => {
    const { press, marked } = await cards({ watched: true }, { watched: true });
    await press(1, 'watched');
    expect(marked(0)).toBe(false);
    expect(marked(1)).toBe(false);
  });

  it('issue-90: a refused mark is taken back from both', async () => {
    status = 502;
    const { press, marked } = await cards({}, {});
    const answer = holdWrites();
    await press(0, 'mark as watched');
    expect([marked(0), marked(1)]).toEqual([true, true]);
    await answer();
    expect([marked(0), marked(1)]).toEqual([false, false]);
  });

  it('issue-90: a show’s mark is on neither before it is taken, then on both', async () => {
    const show: Card = { type: 'series' };
    const { press, marked } = await cards(show, show);
    const answer = holdWrites();
    await press(0, 'mark as watched');
    expect([marked(0), marked(1)]).toEqual([false, false]);
    await answer();
    expect([marked(0), marked(1)]).toEqual([true, true]);
  });

  it('issue-90: a card of another title is left as it was', async () => {
    const { press, marked } = await cards({}, { id: 'm2' });
    await press(0, 'mark as watched');
    expect(marked(1)).toBe(false);
  });

  it('issue-90: a mark that leaves one card takes the other’s along where watched titles are hidden', async () => {
    const { press, marked, there } = await cards({}, { drop: true });
    await press(0, 'mark as watched');
    expect(marked(0)).toBe(true);
    expect(there(1)).toBe(false);
  });

  it('issue-90: a later read of one, asked after the press, does not take the mark from the other', async () => {
    const before = { askedAt: 0 };
    const { press, marked, show } = await cards({ read: before }, { read: before });
    await press(0, 'mark as watched');
    await show({ read: before }, { watched: true, read: { askedAt: markClock() } });
    expect([marked(0), marked(1)]).toEqual([true, true]);
  });

  it('issue-90: a card that comes after the press, with a read asked before it, shows the mark', async () => {
    const before = { askedAt: markClock() };
    const { press, marked, show } = await cards({ read: before });
    await press(0, 'mark as watched');
    await show({ read: before }, { read: before });
    expect(marked(1)).toBe(true);
  });

  it('issue-90: once every card of the title is gone, the next one shows what it read', async () => {
    // As at another account's sign-in: the screens give way to the splash.
    const before = { askedAt: markClock() };
    const { press, marked, show } = await cards({ read: before });
    await press(0, 'mark as watched');
    await show();
    await show({ read: before });
    expect(marked(0)).toBe(false);
  });
});
