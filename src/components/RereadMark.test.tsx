// A later read of a title says what its pressed watched mark shows (issue 88):
// the title page and a card of the search, against a server the test answers.

import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG_UPDATED } from '../hooks/useCatalogEvents';
import { pass, serve } from '../test/server';
import { DetailPage } from './DetailPage';
import { SearchPage } from './SearchPage';

vi.mock('react-oidc-context', () => import('../test/auth'));

const title = 'Quibbleton Teapots';

/** Whether the server holds the film as watched. */
let marked: boolean;
/** What it answers a mark or an unmark; a refusal writes nothing. */
let status: number;

function server() {
  const item = () => ({ id: 'm1', type: 'movie', title, watched_at: marked ? '2026-12-23T10:00:00Z' : null });
  serve((method, path) => {
    const [route] = path.split('?');
    if (method !== 'GET' && route === '/api/v1/me/items/m1/watched') {
      if (status < 300) marked = method === 'POST';
      return { status };
    }
    if (route === '/api/v1/items/m1') return { body: item() };
    if (route === '/api/v1/search') return { body: { items: [item()], people: [] } };
    return undefined;
  });
}

/** The catalog changed: what is on screen is read again. */
async function readAgain() {
  act(() => void window.dispatchEvent(new Event(CATALOG_UPDATED)));
  await pass(100);
}

/** Holds the answers to `match`, as the server's were when asked, until
 *  released. */
function hold(match: (method: string, path: string) => boolean) {
  const inner = globalThis.fetch;
  const held: (() => void)[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const answer = inner(url, init);
    if (!match(init?.method ?? 'GET', url.split('?')[0])) return answer;
    const got = await answer;
    await new Promise<void>((release) => held.push(release));
    return got;
  });
  return {
    held,
    release: async () => {
      held.splice(0).forEach((r) => r());
      await pass(100);
    },
  };
}

interface Surface {
  /** Presses the mark, or takes it off. */
  press: (marking: boolean) => Promise<void>;
  shows: () => boolean;
}

async function titlePage(): Promise<Surface> {
  const view = render(<DetailPage itemId="m1" />);
  await pass(100);
  return {
    press: async (marking) => {
      fireEvent.click(view.getByRole('button', { name: marking ? 'mark as watched' : 'watched' }));
      await pass(100);
      if (!marking) return;
      const dialog = document.querySelector<HTMLElement>('[role="dialog"], dialog')!;
      fireEvent.click(within(dialog).getByRole('button', { name: 'mark as watched' }));
      await pass(100);
    },
    shows: () => view.queryByRole('button', { name: 'watched' }) !== null,
  };
}

async function searchCard(): Promise<Surface> {
  const view = render(<SearchPage query="teapots" />);
  await pass(100);
  return {
    press: async (marking) => {
      fireEvent.click(view.getByRole('button', { name: `More for ${title}` }));
      fireEvent.click(view.getByRole('menuitem', { name: marking ? 'mark as watched' : 'watched' }));
      await pass(100);
    },
    shows: () => view.queryByRole('img', { name: /watched/i }) !== null,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  marked = false;
  status = 204;
  // The search page measures its posters; jsdom has no screen to match.
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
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

describe.each([
  ['a film’s title page', titlePage, '/api/v1/items/m1'],
  ['a card of the search', searchCard, '/api/v1/search'],
])('issue-88: %s', (_, open, readPath) => {
  async function surface(watched: boolean) {
    marked = watched;
    server();
    return open();
  }

  it('issue-88: a pressed mark that a later read finds gone is gone', async () => {
    const { press, shows } = await surface(false);
    await press(true);
    expect(shows()).toBe(true);
    marked = false; // taken off elsewhere
    await readAgain();
    expect(shows()).toBe(false);
  });

  it('issue-88: a taken off mark that a later read finds set is set', async () => {
    const { press, shows } = await surface(true);
    await press(false);
    expect(shows()).toBe(false);
    marked = true; // marked again elsewhere
    await readAgain();
    expect(shows()).toBe(true);
  });

  it('issue-88: a read under way before the press does not undo it', async () => {
    const { press, shows } = await surface(false);
    const reads = hold((method, path) => method === 'GET' && path === readPath);
    await readAgain();
    expect(reads.held).toHaveLength(1);
    await press(true);
    await reads.release();
    expect(shows()).toBe(true);
  });

  it('issue-88: a read asked while the press is on its way does not undo it', async () => {
    const { press, shows } = await surface(false);
    const writes = hold((method) => method !== 'GET');
    await press(true);
    marked = false; // read as it was before the server took the press
    const reads = hold((method, path) => method === 'GET' && path === readPath);
    await readAgain();
    expect(reads.held).toHaveLength(1);
    await writes.release();
    await reads.release();
    expect(shows()).toBe(true);
  });

  it('issue-88: a refused press after a later read shows what that read said', async () => {
    const { press, shows } = await surface(false);
    await press(true);
    marked = false;
    await readAgain();
    status = 502;
    await press(true);
    expect(shows()).toBe(false);
  });
});
