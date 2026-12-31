// The menu of a title's page and of an episode's actions line (change 6.C31),
// against a server the test answers. Keys, sizes and what a browser draws are
// in browser/wrong-menu.spec.ts.

import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG_UPDATED } from '../hooks/useCatalogEvents';
import { loadRuntimeConfig } from '../lib/runtimeConfig';
import { WRONG_WAITS_MS, forgetWrong } from '../lib/wrongTitle';
import { TOKEN } from '../test/auth';
import { pass, serve, type Answer } from '../test/server';
import { DetailPage } from './DetailPage';
import { WrongMenu } from './WrongMenu';

vi.mock('react-oidc-context', () => import('../test/auth'));

const episode = (id: string, n: number) => ({ id, type: 'episode', title: `Part ${n}`, season_number: 1, episode_number: n, duration_ms: 2_460_000 });

/** `wrong` of each title as the server reads it, absent where not named. */
let read: Record<string, unknown>;
/** What the next presses answer; none left, the state the press asks. */
let answers: (Answer | 'held' | 'down')[];
/** The presses as sent: "PUT m1". */
let presses: string[];
let bearers: (string | undefined)[];
/** Answers the oldest press held. */
let held: ((answer: Answer) => void)[];
/** Reads of the title held back until released. */
let holdReads: boolean;
let heldReads: (() => void)[];

async function offer(features: Record<string, unknown> = { wrongTitle: true }) {
  const items: Record<string, object> = {
    m1: { id: 'm1', type: 'movie', title: 'The Marzipan Barometer' },
    m2: { id: 'm2', type: 'movie', title: 'Gravel Lantern' },
    s1: { id: 's1', type: 'series', title: 'Quibbleton Teapots' },
  };
  const wrongOf = (id: string) => (id in read ? { wrong: read[id] } : {});
  serve((_method, path) => {
    const [route] = path.split('?');
    if (route === '/api/config') return { body: { features } };
    const item = /^\/api\/v1\/items\/(\w+)$/.exec(route)?.[1];
    if (item) return { body: { ...items[item], ...wrongOf(item) } };
    if (route === '/api/v1/series/s1/episodes') {
      return { body: { seasons: [{ season: 1, episodes: [1, 2].map((n) => ({ ...episode(`e${n}`, n), ...wrongOf(`e${n}`) })) }] } };
    }
    return undefined;
  });
  const server = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const id = /^\/api\/v1\/items\/(\w+)\/wrong$/.exec(input)?.[1];
    if (!id) {
      const answer = await server(input, init);
      if (holdReads && /\/api\/v1\/(items\/\w+|series\/\w+\/episodes)$/.test(input)) {
        // What the server said as it was asked, arriving late.
        const body = await answer.json();
        await new Promise<void>((resolve) => heldReads.push(resolve));
        return { ...answer, ok: true, status: 200, json: async () => body } as Response;
      }
      return answer;
    }
    presses.push(`${init!.method} ${id}`);
    bearers.push((init!.headers as Record<string, string>).Authorization);
    let answer = answers.shift() ?? { body: { state: init!.method === 'PUT' ? 'reported' : null } };
    if (answer === 'down') throw new TypeError('Failed to fetch');
    if (answer === 'held') {
      answer = await new Promise<Answer>((resolve, reject) => {
        held.push(resolve);
        init!.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    }
    const status = answer.status ?? 200;
    const body = answer.body;
    return { status, ok: status < 300, json: async () => body } as Response;
  });
  await loadRuntimeConfig();
}

const release = async (answer: Answer = { body: { state: 'reported' } }) => {
  held.shift()!(answer);
  await pass();
};

async function open(id = 'm1') {
  const view = render(<DetailPage itemId={id} />);
  await pass(100);
  return view;
}

type View = ReturnType<typeof render>;
const button = (view: View, name: string) => view.getByRole('button', { name: `more for ${name}` });
const item = (view: View) => view.getByRole('menuitem');
const press = async (view: View) => {
  fireEvent.click(item(view));
  await pass();
};
/** Opens the menu of `name` and gives its item's text. */
async function openMenu(view: View, name = 'The Marzipan Barometer') {
  fireEvent.click(button(view, name));
  await pass();
  return item(view).textContent;
}
const menuOf = async (view: View, name?: string) => openMenu(view, name);
/** The page reads again, as when the catalog changed or a person comes back. */
const readAgain = async () => {
  await act(async () => {
    window.dispatchEvent(new Event(CATALOG_UPDATED));
  });
  await pass(100);
};
const pageText = () => document.body.textContent ?? '';

describe('6.C31: wrong movie, wrong show, wrong episode', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    forgetWrong();
    read = {};
    answers = [];
    presses = [];
    bearers = [];
    held = [];
    holdReads = false;
    heldReads = [];
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  for (const [what, features] of [
    ['left out', {}],
    ['false', { wrongTitle: false }],
    ['anything but true', { wrongTitle: 'yes' }],
  ] as const) {
    it(`draws neither button nor menu where features.wrongTitle is ${what}`, async () => {
      await offer(features);
      read = { s1: 'reported', e1: 'reported' };
      const view = await open('s1');
      expect(view.getByRole('button', { name: 'like' })).toBeTruthy();
      expect(view.getAllByRole('group')).toHaveLength(2);
      expect(view.queryByRole('button', { name: /^more for / })).toBeNull();
      expect(pageText()).not.toMatch(/wrong|reported/);
    });
  }

  it('stands last in the title row, and its menu holds the one item, named for the kind', async () => {
    await offer();
    const view = await open('m1');
    const trigger = button(view, 'The Marzipan Barometer');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    const row = view.getByRole('button', { name: 'like' }).parentElement!;
    expect([...row.querySelectorAll('button')].pop()).toBe(trigger);
    expect(await openMenu(view)).toBe('wrong movie');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const menu = view.getByRole('menu', { name: 'more for The Marzipan Barometer' });
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1);
    expect(document.activeElement).toBe(item(view));
  });

  it('says wrong show on a show and wrong episode in an episode’s row, each of its own title', async () => {
    await offer();
    const view = await open('s1');
    for (const code of ['S01E01', 'S01E02']) {
      const actions = view.getByRole('group', { name: new RegExp(`^${code} `) });
      expect([...actions.querySelectorAll('button')].pop()).toBe(button(view, code));
    }
    expect(await menuOf(view, 'Quibbleton Teapots')).toBe('wrong show');
    await press(view);
    expect(item(view).textContent).toBe('wrong show · reported');
    fireEvent.click(button(view, 'Quibbleton Teapots'));
    expect(await menuOf(view, 'S01E02')).toBe('wrong episode');
    await press(view);
    expect(item(view).textContent).toBe('wrong episode · reported');
    expect(presses).toEqual(['PUT s1', 'PUT e2']);
    expect(bearers).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]);
    fireEvent.click(button(view, 'S01E02'));
    expect(await menuOf(view, 'S01E01')).toBe('wrong episode');
  });

  it('keeps an episode’s state over a season shut and opened again', async () => {
    await offer();
    const view = await open('s1');
    await openMenu(view, 'S01E01');
    await press(view);
    fireEvent.click(view.getByRole('button', { name: /^Season 1/ }));
    expect(view.queryByRole('button', { name: 'more for S01E01' })).toBeNull();
    fireEvent.click(view.getByRole('button', { name: /^Season 1/ }));
    expect(await openMenu(view, 'S01E01')).toBe('wrong episode · reported');
  });

  for (const [was, sends, then] of [
    [null, 'PUT', 'wrong movie · reported'],
    ['reported', 'DELETE', 'wrong movie'],
    ['corrected', 'PUT', 'wrong movie · reported'],
    ['checked', 'PUT', 'wrong movie · reported'],
  ] as const) {
    it(`from ${was ?? 'none'}, a press sends ${sends} and says “${then}”`, async () => {
      await offer();
      read = { m1: was };
      const view = await open();
      expect(await openMenu(view)).toBe(was ? `wrong movie · ${was}` : 'wrong movie');
      // The check stands before "reported" alone.
      expect(item(view).querySelector('svg.lucide-check') !== null).toBe(was === 'reported');
      await press(view);
      expect(presses).toEqual([`${sends} m1`]);
      expect(item(view).textContent).toBe(then);
      expect(item(view).querySelector('svg.lucide-check') !== null).toBe(then.endsWith('reported'));
    });
  }

  it('changes at the press, keeps the menu open and the focus, and sends one request at a time', async () => {
    await offer();
    const view = await open();
    await openMenu(view);
    answers = ['held'];
    await press(view);
    expect(item(view).textContent).toBe('wrong movie · reported');
    await press(view);
    await press(view);
    expect(presses).toEqual(['PUT m1']);
    expect(view.getByRole('menu')).toBeTruthy();
    expect(document.activeElement).toBe(item(view));
    // The server's answer stands, whatever the press had shown.
    await release({ body: { state: 'checked' } });
    expect(item(view).textContent).toBe('wrong movie · checked');
  });

  it('tells a screen reader the item’s text as it changes, and nothing before a press', async () => {
    await offer();
    const view = await open();
    const said = () => view.getByRole('status', { hidden: false }).textContent;
    // There before anything changes in it, and empty.
    expect(said()).toBe('');
    await openMenu(view);
    expect(said()).toBe('');
    answers = [{ status: 500 }];
    await press(view);
    expect(said()).toBe('wrong movie · not sent');
    fireEvent.click(button(view, 'The Marzipan Barometer'));
    await pass();
    expect(said()).toBe('');
    await openMenu(view);
    expect(said()).toBe('');
  });

  for (const [what, answer] of [
    ['a failure', { status: 500 }],
    ['too many presses', { status: 429, body: { error: 'too_many' } }],
    ['a title not there', { status: 404 }],
    ['the platform taking none', { status: 503, body: { error: 'wrong_title_off' } }],
    ['no connection', 'down'],
  ] as const) {
    it(`goes back and says not sent after ${what}; the next press sends the same`, async () => {
      await offer();
      const view = await open();
      await openMenu(view);
      answers = [answer];
      await press(view);
      expect(item(view).textContent).toBe('wrong movie · not sent');
      expect(view.getByRole('menu')).toBeTruthy();
      expect(document.activeElement).toBe(item(view));
      await press(view);
      expect(item(view).textContent).toBe('wrong movie · reported');
      expect(presses).toEqual(['PUT m1', 'PUT m1']);
    });
  }

  it('keeps reported after a take-back that failed, and takes it back at the next press', async () => {
    await offer();
    read = { m1: 'reported' };
    const view = await open();
    await openMenu(view);
    answers = [{ status: 429 }];
    await press(view);
    expect(item(view).textContent).toBe('wrong movie · reported · not sent');
    await press(view);
    expect(item(view).textContent).toBe('wrong movie');
    expect(presses).toEqual(['DELETE m1', 'DELETE m1']);
  });

  it('gives up a press that is never answered', async () => {
    await offer();
    const view = await open();
    await openMenu(view);
    answers = ['held'];
    await press(view);
    await pass(WRONG_WAITS_MS - 1);
    expect(item(view).textContent).toBe('wrong movie · reported');
    await pass(1);
    expect(item(view).textContent).toBe('wrong movie · not sent');
  });

  it('says nothing of it outside the menu, and logs nothing', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    await offer();
    const view = await open();
    const before = pageText();
    await openMenu(view);
    answers = [{ status: 500 }, 'down'];
    await press(view);
    await press(view);
    await press(view);
    fireEvent.click(button(view, 'The Marzipan Barometer'));
    await pass(5000);
    expect(pageText()).toBe(before);
    expect(view.queryByRole('dialog')).toBeNull();
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it('changes nothing on the title the person has gone on to when an answer arrives late', async () => {
    await offer();
    const view = await open('m1');
    await openMenu(view);
    answers = ['held'];
    await press(view);
    view.rerender(<DetailPage itemId="m2" />);
    await pass(100);
    expect(view.queryByRole('menu')).toBeNull();
    expect(await openMenu(view, 'Gravel Lantern')).toBe('wrong movie');
    await release({ status: 500 });
    expect(item(view).textContent).toBe('wrong movie');
    expect(view.getByRole('status').textContent).toBe('');
    // And the one left says what became of its press.
    view.rerender(<DetailPage itemId="m1" />);
    await pass(100);
    expect(await openMenu(view)).toBe('wrong movie · not sent');
  });

  it('shows what the server says when the page reads again', async () => {
    await offer();
    const view = await open();
    await openMenu(view);
    await press(view);
    read = { m1: 'corrected' };
    await readAgain();
    expect(item(view).textContent).toBe('wrong movie · corrected');
    read = { m1: null };
    await readAgain();
    expect(item(view).textContent).toBe('wrong movie');
  });

  it('is not undone by a read that was asked before the answer', async () => {
    await offer();
    read = { m1: null };
    const view = await open();
    await openMenu(view);
    holdReads = true;
    await readAgain();
    holdReads = false;
    await press(view);
    heldReads.splice(0).forEach((resolve) => resolve());
    await pass(100);
    expect(item(view).textContent).toBe('wrong movie · reported');
  });

  it('keeps an episode’s answer over an episode read that was asked before it', async () => {
    await offer();
    read = { e1: null };
    const view = await open('s1');
    await openMenu(view, 'S01E01');
    holdReads = true;
    await readAgain();
    holdReads = false;
    await press(view);
    expect(heldReads.length).toBeGreaterThan(0);
    heldReads.splice(0).forEach((resolve) => resolve());
    await pass(100);
    expect(item(view).textContent).toBe('wrong episode · reported');
  });

  it('takes the focus to the item pressed, where the browser gives a button none', async () => {
    await offer();
    const view = await open();
    await openMenu(view);
    button(view, 'The Marzipan Barometer').focus();
    await press(view);
    expect(document.activeElement).toBe(item(view));
  });

  it('leaves a press on another control to that control', async () => {
    await offer();
    const view = await open();
    await openMenu(view);
    // True: not prevented, so the browser does with it what it does.
    expect(fireEvent.mouseDown(view.getByRole('button', { name: 'like' }))).toBe(true);
    await pass();
    expect(view.queryByRole('menu')).toBeNull();
    expect(document.activeElement).not.toBe(button(view, 'The Marzipan Barometer'));
  });

  it('closes on Escape with the focus on its button', async () => {
    await offer();
    const view = await open();
    await openMenu(view);
    const trigger = button(view, 'The Marzipan Barometer');
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    await pass();
    expect(view.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('brings its item out from under a bar at the foot', async () => {
    const scrolled: [Element, unknown][] = [];
    // jsdom has no scrolling of its own.
    Element.prototype.scrollIntoView = function (this: Element, how?: unknown) {
      scrolled.push([this, how]);
    };
    try {
      await offer();
      const view = await open();
      await openMenu(view);
      expect(scrolled).toContainEqual([item(view), { block: 'nearest' }]);
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('says the same wherever the same title stands twice', async () => {
    await offer();
    const of = { wrong: null };
    const view = render(
      <>
        <WrongMenu id="e1" kind="episode" name="first" of={of} />
        <WrongMenu id="e1" kind="episode" name="second" of={of} />
      </>,
    );
    await pass();
    await openMenu(view, 'first');
    answers = ['held'];
    await press(view);
    fireEvent.click(button(view, 'first'));
    expect(await openMenu(view, 'second')).toBe('wrong episode · reported');
    await press(view);
    expect(presses).toEqual(['PUT e1']);
    await release({ status: 500 });
    expect(item(view).textContent).toBe('wrong episode · not sent');
    fireEvent.click(button(view, 'second'));
    expect(await openMenu(view, 'first')).toBe('wrong episode · not sent');
  });

  it('closes on a press beside it, and only one menu is open at a time', async () => {
    await offer();
    const view = await open('s1');
    await openMenu(view, 'S01E01');
    fireEvent.mouseDown(document.body);
    await pass();
    expect(view.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button(view, 'S01E01'));
    await openMenu(view, 'S01E01');
    fireEvent.click(button(view, 'S01E02'));
    await pass();
    expect(view.getAllByRole('menu')).toHaveLength(1);
    expect(view.getByRole('menu', { name: 'more for S01E02' })).toBeTruthy();
  });
});
