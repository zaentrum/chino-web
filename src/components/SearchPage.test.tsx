// The search page in a DOM (docs/chino, addons in the apps, 19.5.1 and
// 19.C22): where the buttons of the old slot search.empty show, and what
// stands under what, on the answers recorded from portal-api and the sample
// addon.

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import list from '../../harness/recorded/list.json';
import listNone from '../../harness/recorded/list-none.json';
import found from '../../harness/recorded/find-el.json';
import slot from '../../harness/recorded/slots-search-empty.json';
import { TOKEN } from '../test/auth';
import { pass, serve, SILENCE, type Answer } from '../test/server';

vi.mock('react-oidc-context', () => import('../test/auth'));

const ISSUER = 'https://sign-in.example';

const BUTTON = slot.body[0].label;
const SLOT_READ = 'GET /api/v1/extensions?slot=search.empty';
const GROUP = 'Sample addon';

const PERSON = { id: 'p1', name: 'Ada Example', credits: 1 };
const TITLE = { id: 't1', title: 'An Open Title', type: 'movie' };

/**
 * The search page for `query`, as the app draws it, with its list of
 * contributions read; each test gets the app's modules anew, and so a tab of
 * its own.
 */
async function searchPage({ contributions = list.body as unknown, search = { body: { items: [], people: [] } } as Answer, query = 'el' } = {}) {
  let answer = contributions;
  const asked = serve((method, path) => {
    if (path === '/api/config') return { body: { oidcEnabled: true, oidcIssuer: ISSUER, features: { extensions: true } } };
    if (path.startsWith('/api/portal/contributions/chino?')) return answer === SILENCE ? SILENCE : { body: answer };
    if (path.startsWith('/api/portal/contributions/chino/sample/find?')) return { body: found.body };
    if (path.startsWith('/api/v1/search?')) return search;
    // The button's address is one of the app's own origin.
    if (`${method} ${path}` === SLOT_READ) return { body: slot.body.map((b) => ({ ...b, url: `${window.location.origin}/sample` })) };
    return undefined;
  });
  const { loadRuntimeConfig } = await import('../lib/runtimeConfig');
  const { useContributionsReading } = await import('../hooks/useContributions');
  const { SearchPage } = await import('./SearchPage');
  await loadRuntimeConfig();
  function Page() {
    useContributionsReading();
    return <SearchPage query={query} />;
  }
  const page = render(<Page />);
  // Past the pause after the last key, so a group is asked.
  await pass(250);
  return { asked, page };
}

const button = () => screen.queryByRole('link', { name: BUTTON });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  // The browser's storage, with the sign-in it keeps for all its tabs: the
  // list is read only for that account. A stand-in, as a Node with its own
  // localStorage hides jsdom's.
  const kept = new Map([[`oidc.user:${ISSUER}:chino`, JSON.stringify({ access_token: TOKEN })]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  // What jsdom has none of, and the page measures its posters with.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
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

test('19.C22: where an addon adds a group to search, a search that found nothing shows its group and no button of search.empty', async () => {
  const { asked } = await searchPage();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^No results/);
  expect(screen.getByRole('heading', { level: 2, name: new RegExp(GROUP) })).toBeTruthy();
  expect(button()).toBeNull();
  expect(asked).not.toContain(SLOT_READ);
});

test('19.C22: where no addon adds a group to search, a search that found nothing shows the buttons of search.empty', async () => {
  const { asked } = await searchPage({ contributions: listNone.body });
  expect(button()).toBeTruthy();
  expect(asked).toContain(SLOT_READ);
});

test('19.C22: while the list of contributions is still asked for, the buttons of search.empty wait', async () => {
  const { asked } = await searchPage({ contributions: SILENCE });
  expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^No results/);
  expect(button()).toBeNull();
  expect(asked).not.toContain(SLOT_READ);
});

test('19.C22: a search that found something shows no button of search.empty', async () => {
  const { asked } = await searchPage({ contributions: listNone.body, search: { body: { items: [], people: [PERSON] } } });
  expect(screen.getByText(PERSON.name)).toBeTruthy();
  expect(button()).toBeNull();
  expect(asked).not.toContain(SLOT_READ);
});

/** Whether `a` stands before `b` on the page. */
const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

test('19.C9: the groups stand after the library\'s titles and cast & crew', async () => {
  await searchPage({ search: { body: { items: [TITLE], people: [PERSON] } } });
  const title = screen.getAllByText(TITLE.title)[0];
  const people = screen.getByRole('heading', { name: 'Cast & crew' });
  const group = screen.getByRole('heading', { name: new RegExp(GROUP) });
  expect(before(screen.getByRole('heading', { level: 1 }), title)).toBe(true);
  expect(before(title, people)).toBe(true);
  expect(before(people, group)).toBe(true);
});

test('19.C9: a search of the library that failed says so over the groups, and shows no button of search.empty', async () => {
  await searchPage({ search: { status: 500 } });
  const heading = screen.getByRole('heading', { level: 1 });
  expect(heading.textContent).toMatch(/^couldn.t search/i);
  expect(before(screen.getByRole('button', { name: /try again/i }), screen.getByRole('heading', { name: new RegExp(GROUP) }))).toBe(true);
  expect(button()).toBeNull();
});
