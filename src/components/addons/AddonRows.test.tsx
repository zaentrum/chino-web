// A list of an addon's read again while a person is on one of its rows, in a
// DOM (docs/chino, addons in the apps, 19.7 and 19.8): which row the open
// menu, the focus, the question and what a screen reader is told stay with.

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import list from '../../../harness/recorded/list.json';
import kept from '../../../harness/recorded/kept-progress.json';
import { contentPath } from '../../lib/contributionContent';
import { contributionListOf, findContribution } from '../../lib/contributions';
import { pass, serve } from '../../test/server';
import { AddonContent } from './AddonContent';

vi.mock('react-oidc-context', () => import('../../test/auth'));

const KEPT = findContribution(contributionListOf(list.body)!.contributions, 'sample', 'kept')!;
const READ = `GET ${kept.request.path}`;

const PAGE = { item: 'one-page' };
const action = (key: string, values: Record<string, string | number>, more: object = {}) => ({ key, label: key, with: values, ...more });
const letGo = (id: number, more: object = {}) => action('let-go', { id }, more);
const row = (title: string, fields: object = {}) => ({ title, ...fields });
/** A row on its way, so that the page reads itself again. */
const MOVING = row('Moving', { open: { item: 'moving' }, progress: { state: 'active', share: 10 } });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The page with `rows` and the moving row under them; `next` reads again. */
async function listPage(rows: object[]) {
  let items = [...rows, MOVING];
  const sent: string[] = [];
  serve((method, path) => {
    if (`${method} ${path}` === READ) return { body: { ...kept.body, items } };
    return method === 'POST' ? { body: {} } : undefined;
  });
  const served = globalThis.fetch;
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') sent.push(`${input.slice(contentPath(KEPT).length)} ${init.body}`);
    return served(input, init);
  });
  const page = render(<AddonContent contribution={KEPT} place="page" acts />);
  await pass();
  return {
    sent,
    told: () => page.container.querySelector('p[role="status"]')!.textContent,
    async next(...after: object[]) {
      items = [...after, MOVING];
      await pass(5_000);
    },
  };
}

const triggers = (title: string) => screen.queryAllByRole('button', { name: `actions for ${title}` });
const menus = () => screen.queryAllByRole('menu');

async function openMenu(title: string, nth = 0) {
  const trigger = triggers(title)[nth];
  trigger.focus();
  fireEvent.click(trigger);
  await pass();
}

async function press(label: string) {
  fireEvent.click(screen.getByRole('menuitem', { name: label }));
  await pass();
}

test('two rows of one page are each known by their values: the open menu leaves with its row, the other is not told', async () => {
  const first = row('First', { open: PAGE, status: { text: 'waiting' }, actions: [letGo(1)] });
  const second = row('Second', { open: PAGE, status: { text: 'kept' }, actions: [letGo(2)] });
  const page = await listPage([first, second]);
  await openMenu('First');
  await page.next(second);

  expect(menus()).toHaveLength(0);
  expect(page.told()).toBe('');
  expect(document.activeElement).toBe(triggers('Second')[0]);
});

test('two rows still equal: no menu stays open over a read in which one of them left, and the other is not told', async () => {
  const first = row('First', { open: PAGE, status: { text: 'waiting' } , actions: [letGo(1)] });
  const second = row('Second', { open: PAGE, status: { text: 'kept' }, actions: [letGo(1)] });
  const page = await listPage([first, second]);
  await openMenu('Second');
  await page.next(second);

  expect(menus()).toHaveLength(0);
  expect(page.told()).toBe('');
  expect(document.activeElement).toBe(triggers('Second')[0]);
});

test('two rows alike in everything: one leaves, and no menu stays open; while both stay, it does', async () => {
  const same = row('Same', { open: PAGE, actions: [letGo(1)] });
  const page = await listPage([same, same]);
  await openMenu('Same');
  await page.next(same, same);
  expect(menus()).toHaveLength(1);
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'let-go' }));

  await page.next(same);
  expect(menus()).toHaveLength(0);
  expect(document.activeElement).toBe(triggers('Same')[0]);
});

test('a row without open that gains a button is the same row: menu and focus stay, and its new status is told', async () => {
  const before = row('Film', { status: { text: 'copying' }, actions: [letGo(8)] });
  const failed = row('Film', { status: { text: 'failed' }, actions: [action('retry', { id: 8 }), letGo(8)] });
  const page = await listPage([before]);
  await openMenu('Film');
  await page.next(failed);

  expect(menus()).toHaveLength(1);
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'let-go' }));
  expect(page.told()).toBe('Film, failed');
});

test('a row whose values changed is matched by its title, and a press sends what the menu showed when it was opened', async () => {
  const before = row('Film', { status: { text: 'copying' }, actions: [letGo(1)] });
  const after = row('Film', { status: { text: 'failed' }, actions: [action('retry', { id: 2 }), letGo(2)] });
  const page = await listPage([before]);
  await openMenu('Film');
  await page.next(after);

  expect(page.told()).toBe('Film, failed');
  expect(screen.queryByRole('menuitem', { name: 'retry' })).toBeNull();
  await press('let-go');
  expect(page.sent).toEqual(['/actions/let-go {"id":1}']);
});

test('a renamed row keeps its menu, known by where it leads and its values', async () => {
  const page = await listPage([row('Film', { open: PAGE, actions: [letGo(1)] })]);
  await openMenu('Film');
  await page.next(row('Film (2)', { open: PAGE, actions: [letGo(1)] }));
  expect(menus()).toHaveLength(1);
});

test('the question of a row that left closes, and nothing is sent', async () => {
  const asks = (id: number) => letGo(id, { confirm: 'Sure?' });
  const first = row('First', { open: PAGE, actions: [asks(1)] });
  const second = row('Second', { open: PAGE, actions: [asks(2)] });
  const page = await listPage([first, second]);
  await openMenu('First');
  await press('let-go');
  expect(screen.getByRole('dialog')).toBeTruthy();
  await page.next(second);

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(page.sent).toEqual([]);
  expect(document.activeElement).toBe(triggers('Second')[0]);
});

test('19.7: the question closes and nothing is sent once its row, which stays, offers that action no more', async () => {
  const asks = letGo(1, { confirm: 'Sure?' });
  // Another button in its place; the same button for other values; none left but another.
  const afterwards = [[action('retry', { id: 1 })], [letGo(2, { confirm: 'Sure?' })], []];
  for (const actions of afterwards) {
    const page = await listPage([row('Film', { open: PAGE, actions: [asks] })]);
    await openMenu('Film');
    await press('let-go');
    expect(screen.getByRole('dialog')).toBeTruthy();
    await page.next(row('Film', { open: PAGE, actions }));

    expect(screen.queryByRole('dialog'), JSON.stringify(actions)).toBeNull();
    expect(page.sent).toEqual([]);
    cleanup();
  }
});

test('19.7: an open menu still shows an action withdrawn meanwhile; one that asks first is then not sent', async () => {
  const page = await listPage([row('Film', { open: PAGE, actions: [letGo(1, { confirm: 'Sure?' })] })]);
  await openMenu('Film');
  await page.next(row('Film', { open: PAGE, actions: [action('retry', { id: 1 })] }));
  await press('let-go');

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(page.sent).toEqual([]);
});

test('the question of a row that stays is kept, and sends what was pressed', async () => {
  const asks = (id: number) => letGo(id, { confirm: 'Sure?' });
  const second = row('Second', { open: PAGE, actions: [asks(2)] });
  const page = await listPage([row('First', { open: PAGE, actions: [asks(1)] }), second]);
  await openMenu('Second');
  await press('let-go');
  await page.next(second);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'let-go' }));
  await pass();
  expect(page.sent).toEqual(['/actions/let-go {"id":2}']);
});
