// A page of an addon's with a progress, in a DOM (docs/chino, addons in the
// apps, 19.8 and 19.C21): what a person sees and what the page asks the
// server, on the answers recorded from portal-api and the sample addon.

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import list from '../../../harness/recorded/list.json';
import kept from '../../../harness/recorded/kept-progress.json';
import title from '../../../harness/recorded/title-progress-tears.json';
import keep from '../../../harness/recorded/keep-sintel.json';
import { contentPath } from '../../lib/contributionContent';
import { contributionListOf, findContribution } from '../../lib/contributions';
import { pass, serve, setVisibility } from '../../test/server';
import { AddonContent } from './AddonContent';

vi.mock('react-oidc-context', () => import('../../test/auth'));

const LIST = contributionListOf(list.body)!;
const KEPT = findContribution(LIST.contributions, 'sample', 'kept')!;
const TITLE = findContribution(LIST.contributions, 'sample', 'title')!;

const LIST_READ = `GET ${kept.request.path}`;
// The app writes a read's values in the order of their names.
const TITLE_READ = `GET ${contentPath(TITLE, { kind: 'movie', id: '4' })}`;

/** The recorded list, every progress of it in `state`. */
function listIn(state: 'active' | 'waiting' | 'failed') {
  const body = structuredClone(kept.body) as { items: { progress?: { state: string } }[] };
  for (const item of body.items) if (item.progress) item.progress.state = state;
  return body;
}

/** The page of the list, read once. */
async function listPage(body: () => unknown) {
  const asked = serve((method, path) => (`${method} ${path}` === LIST_READ ? { body: body() } : undefined));
  const page = render(<AddonContent contribution={KEPT} place="page" />);
  await pass();
  return { asked, page };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  cleanup();
  await setVisibility('visible');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('19.C21: a page reads again every 5 seconds while something moves, every 30 while all wait, and no more once nothing is on its way', async () => {
  let state: 'active' | 'waiting' | 'failed' = 'active';
  const { asked } = await listPage(() => listIn(state));
  expect(asked).toEqual([LIST_READ]);

  await pass(4_999);
  expect(asked).toHaveLength(1);
  await pass(1);
  expect(asked).toEqual([LIST_READ, LIST_READ]);

  state = 'waiting';
  await pass(5_000);
  expect(asked).toHaveLength(3);
  await pass(29_999);
  expect(asked).toHaveLength(3);
  state = 'failed';
  await pass(1);
  expect(asked).toHaveLength(4);
  await pass(120_000);
  expect(asked).toHaveLength(4);
});

test('19.C21: a hidden page reads nothing, and reads at once when it is seen again', async () => {
  const { asked } = await listPage(() => listIn('active'));

  await setVisibility('hidden');
  await pass(60_000);
  expect(asked).toHaveLength(1);

  await setVisibility('visible');
  expect(asked).toHaveLength(2);
  await pass(5_000);
  expect(asked).toHaveLength(3);
});

test('19.C21: a page that went leaves no timer and reads nothing more', async () => {
  const { asked, page } = await listPage(() => listIn('active'));
  await pass(5_000);
  expect(asked).toHaveLength(2);

  page.unmount();
  expect(vi.getTimerCount()).toBe(0);
  await pass(60_000);
  await setVisibility('hidden');
  await setVisibility('visible');
  expect(asked).toHaveLength(2);
});

test('19.C12: after an action the page reads its content again, and on at the pace of what it then shows', async () => {
  // Tears of Steel failed: the page reads no more by itself.
  let body: unknown = title.body;
  const action = `POST ${contentPath(TITLE)}/actions/let-go`;
  const asked = serve((method, path) => {
    if (`${method} ${path}` === TITLE_READ) return { body };
    if (`${method} ${path}` === action) return { body: keep.body };
    return undefined;
  });
  render(<AddonContent contribution={TITLE} place="page" values={{ kind: 'movie', id: '4' }} acts />);
  await pass();
  await pass(60_000);
  expect(asked).toEqual([TITLE_READ]);

  // What the server holds once the action is done: the copy on its way.
  body = { ...title.body, progress: { ...title.body.progress, state: 'active', text: 'copying again' } };
  fireEvent.click(screen.getByRole('button', { name: 'let go' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'let go' }));
  await pass();
  expect(asked).toEqual([TITLE_READ, action, TITLE_READ]);
  expect(screen.getByText(/copying again/, { selector: '[data-progress] span' })).toBeTruthy();

  await pass(5_000);
  expect(asked).toEqual([TITLE_READ, action, TITLE_READ, TITLE_READ]);
});

/** A row of the list, by its title. */
function row(page: ReturnType<typeof render>, name: string): HTMLElement {
  return within(page.container).getByText(name, { selector: 'li span' }).closest('li')!;
}

/** The filled part of a row's bar, null where the row draws none. */
const bar = (li: HTMLElement) => li.querySelector<HTMLElement>('[data-progress] [style*="width"]');

test('19.C21: a list draws each row its bar, at its share', async () => {
  const { page } = await listPage(() => kept.body);
  const shares = (kept.body.items as { title: string; progress?: { share?: number } }[]).filter((i) => i.progress?.share !== undefined);
  expect(shares.length).toBeGreaterThan(0);
  for (const item of shares) {
    expect(bar(row(page, item.title))?.style.width, item.title).toBe(`${item.progress!.share}%`);
  }
});

test('19.C21: the bar is blue while it moves, grey while it waits and red once it failed', async () => {
  const { page } = await listPage(() => kept.body);
  const items = kept.body.items as { title: string; progress?: { state: string; share?: number } }[];
  const colours = { active: 'bg-[#58A6FF]', waiting: 'bg-[#AEB8C2]', failed: 'bg-[#F85149]' };
  for (const [state, colour] of Object.entries(colours)) {
    const item = items.find((i) => i.progress?.state === state && i.progress.share !== undefined)!;
    const filled = bar(row(page, item.title))!;
    expect(Object.values(colours).filter((c) => filled.classList.contains(c)), state).toEqual([colour]);
  }
});
