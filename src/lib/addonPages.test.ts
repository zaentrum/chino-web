// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ADDON_PAGES,
  addonPagePath,
  addonPageRoute,
  REACHED_FROM_APP,
  backStep,
  barName,
  markedEntry,
  menuItemName,
  openAddress,
  pageLookup,
  pagesInMenu,
  reachableOpens,
  reachedFromApp,
  titlePagePath,
  type AddonRoute,
  type PageEntry,
} from './addonPages.ts';
import { contributionListOf, type Contribution } from './contributions.ts';
import { BLOCKS_AFTER_MS, blocksAfter, contentOf, contentPath, shownFor, type Content, type ContentOpen, type Timers } from './contributionContent.ts';
import { failureReason } from './loadFailure.ts';
import { SLOT_ICON_NAMES } from './extensions.ts';

// An addon's pages, and the way to them (docs/chino, addons in the apps,
// 19.5.3 to 19.5.5, 19.12), against what portal-api answered with the
// sample addon installed (harness/recorded/, harness/record.mjs).

function recorded(name: string): { request: { path: string }; status: number; body: unknown } {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}

function listOf(name: string): Contribution[] {
  const list = contributionListOf(recorded(name).body);
  assert.ok(list, name);
  return list.contributions;
}

const LIST = listOf('list');
const SWITCHED_OFF = listOf('list-discover-off');

function sample(key: string): Contribution {
  const c = LIST.find((x) => x.addon === 'sample' && x.key === key);
  assert.ok(c, key);
  return c;
}

function content(name: string, key: string): Content {
  const c = contentOf(recorded(name).body, sample(key));
  assert.ok(c, name);
  return c;
}

const route = (key: string, values: Record<string, string> = {}, addon = 'sample'): AddonRoute => ({ addon, key, values });

/** A clock moved by hand. */
function clock() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; run: () => void }>();
  const timers: Timers = {
    setTimeout(run, ms) {
      const id = next++;
      pending.set(id, { at: now + ms, run });
      return id;
    },
    clearTimeout(id) {
      pending.delete(id as number);
    },
  };
  return {
    timers,
    tick(ms: number) {
      now += ms;
      for (const [id, t] of [...pending].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at > now) continue;
        pending.delete(id);
        t.run();
      }
    },
    get pending() {
      return pending.size;
    },
  };
}

// ─── the address of a page ───────────────────────────────────────────────────

test("19.C11: a page's address names the addon, the page and the values that opened it; a reload or a link reads the same page", () => {
  assert.equal(ADDON_PAGES, '/addon/');
  assert.equal(addonPagePath('sample', 'discover'), '/addon/sample/discover');
  assert.equal(addonPagePath('sample', 'kept'), '/addon/sample/kept');
  // A page for one thing: its values in the order of their names.
  assert.equal(addonPagePath('sample', 'title', { kind: 'movie', id: '3' }), '/addon/sample/title?id=3&kind=movie');
  assert.equal(addonPagePath('sample', 'title', { id: '3', kind: 'movie' }), '/addon/sample/title?id=3&kind=movie');

  // Back from the address: what a reload, a link or back lands on.
  for (const [addon, key, values] of [
    ['sample', 'discover', {}],
    ['sample', 'title', { kind: 'movie', id: '3' }],
    ['my-addon', 'one-thing', { name: 'Ä value / with ? & = #', other: '' }],
  ] as const) {
    const path = addonPagePath(addon, key, values);
    const [p, q = ''] = path.split('?');
    assert.deepEqual(addonPageRoute(p, q), { addon, key, values }, path);
    assert.deepEqual(addonPageRoute(p, `?${q}`), { addon, key, values }, `${path} with its ?`);
  }
  assert.deepEqual(addonPageRoute('/addon/sample/discover/', ''), route('discover'));

  // The page for one thing a deep link opens is read with the values the
  // card opened it with: the same address of portal-api's as recorded.
  const opened = addonPageRoute('/addon/sample/title', 'kind=movie&id=3');
  assert.ok(opened);
  assert.equal(contentPath(opened, opened.values), recorded('title-sintel').request.path.replace('?kind=movie&id=3', '?id=3&kind=movie'));
});

test('19.C11: an address that names no page, or no page of a shape portal-api serves, is no addon\'s page', () => {
  for (const path of [
    '/addon',
    '/addon/',
    '/addon/sample',
    '/addon/sample/',
    '/addons/sample/discover',
    '/addon/sample/discover/more',
    '/x/addon/sample/discover',
    '/addon/Sample/discover',
    '/addon/sample/Discover',
    '/addon/-sample/discover',
    '/addon/sample/1discover',
    '/addon/sample/%E0%A4%A',
    '/addon/sam%2Fple/discover',
  ]) {
    assert.equal(addonPageRoute(path, ''), null, path);
  }
  const long = 'x'.repeat(201);
  for (const search of [
    'Kind=movie',
    '1id=3',
    'id-x=3',
    'id=3&id=4',
    `id=${long}`,
    'id=a%0Ab',
    'id=%E2%80%AEevil',
  ]) {
    assert.equal(addonPageRoute('/addon/sample/title', search), null, search);
  }
  assert.ok(addonPageRoute('/addon/sample/title', `id=${'x'.repeat(200)}`), '200 characters are a value');
  const eight = Array.from({ length: 8 }, (_, i) => `v${i}=x`).join('&');
  assert.ok(addonPageRoute('/addon/sample/title', eight), 'eight values');
  assert.equal(addonPageRoute('/addon/sample/title', `${eight}&v8=x`), null, 'nine values');
});

// ─── what a card or a row opens ──────────────────────────────────────────────

test("19.C11: a card of a library title opens the app's own title page; one of a page for one thing its page, where the person's list names it", () => {
  assert.equal(openAddress({ item: 'demo-sintel' }, 'sample', LIST), '/i/demo-sintel');
  assert.equal(openAddress({ item: 'a/b c' }, 'sample', LIST), '/i/a%2Fb%20c');
  assert.equal(titlePagePath('demo-sintel'), '/i/demo-sintel');
  // The sample's discover cards open its page for one thing, with the values they give.
  assert.equal(openAddress({ key: 'title', with: { id: '7', kind: 'movie' } }, 'sample', LIST), '/addon/sample/title?id=7&kind=movie');
  // Where it leads nowhere: a page the list doesn't name, one in a slot of no
  // page for one thing, or another addon's.
  assert.equal(openAddress({ key: 'nope', with: {} }, 'sample', LIST), null);
  assert.equal(openAddress({ key: 'discover', with: {} }, 'sample', LIST), null);
  assert.equal(openAddress({ key: 'find', with: {} }, 'sample', LIST), null);
  assert.equal(openAddress({ key: 'title', with: { id: '7' } }, 'other', LIST), null);
  assert.equal(openAddress({ key: 'title', with: { id: '7' } }, 'sample', []), null);
});

test('19.C11: a card or a row whose open leads nowhere is drawn and opens nothing; the others keep their open', () => {
  const withTitle = (open: ContentOpen) => openAddress(open, 'sample', LIST);
  const withoutTitle = (open: ContentOpen) => openAddress(open, 'sample', LIST.filter((c) => c.key !== 'title'));
  const opens = (c: Content): (ContentOpen | null)[] => {
    switch (c.template) {
      case 'cards':
        return c.items.map((i) => i.open);
      case 'rows':
        return c.rows.flatMap((r) => r.items.map((i) => i.open));
      case 'list':
        return c.items.map((i) => i.open);
      case 'detail':
        return c.detail.sections.flatMap((s) => s.items.map((i) => i.open));
      case 'facts':
        return [];
    }
  };
  for (const [name, key] of [
    ['discover', 'discover'],
    ['kept', 'kept'],
    ['find-el', 'find'],
    ['more-sintel', 'more'],
    ['title-sintel', 'title'],
  ] as const) {
    const c = content(name, key);
    const before = opens(c);
    assert.ok(before.some((o) => o !== null), `${name} opens something`);
    assert.deepEqual(opens(reachableOpens(c, withTitle)), before, `${name}: every open leads somewhere`);
    const after = opens(reachableOpens(c, withoutTitle));
    assert.equal(after.length, before.length, `${name}: every card and row still drawn`);
    before.forEach((o, i) => {
      if (o && 'item' in o) assert.deepEqual(after[i], o, `${name}: a library title still opens`);
      else assert.equal(after[i], null, `${name}: a page for one thing the list doesn't name opens nothing`);
    });
  }
  const facts = content('about-sintel', 'about');
  assert.equal(reachableOpens(facts, withoutTitle), facts);
});

// ─── a page, looked up ───────────────────────────────────────────────────────

test('19.C11: a page shows once the list names it; it waits while the list is asked, and couldn\'t load where none can be read', () => {
  const discover = pageLookup(LIST, route('discover', { stray: 'x' }), 'waiting');
  assert.equal(discover.shows, 'page');
  if (discover.shows === 'page') {
    assert.equal(discover.contribution, sample('discover'));
    assert.deepEqual(discover.values, {}, "a page of the addon's own is handed nothing");
  }
  const title = pageLookup(LIST, route('title', { kind: 'movie', id: '3' }), 'answered');
  assert.equal(title.shows, 'page');
  if (title.shows === 'page') assert.deepEqual(title.values, { kind: 'movie', id: '3' }, 'a page for one thing its values');
  assert.equal(pageLookup(LIST, route('kept'), 'unreachable').shows, 'page', 'a list kept from before still names it');

  // Not in the list yet: it waits for the list, or says why it couldn't be read.
  assert.deepEqual(pageLookup([], route('discover'), 'waiting'), { shows: 'waiting' });
  assert.deepEqual(pageLookup([], route('discover'), 'unreachable'), { shows: 'failed', reason: failureReason('unreachable') });
  assert.deepEqual(pageLookup([], route('discover'), 'server'), { shows: 'failed', reason: failureReason('server') });
  assert.deepEqual(pageLookup([], route('discover'), 'no-access'), { shows: 'failed', reason: failureReason('no-access') });
});

test('19.C11: a page switched off, or of an addon removed, is gone once the list is known: the app goes back one step', () => {
  // Switched off by an admin: the list read after it doesn't name it.
  assert.ok(SWITCHED_OFF.length > 0 && !SWITCHED_OFF.some((c) => c.key === 'discover'));
  assert.deepEqual(pageLookup(SWITCHED_OFF, route('discover'), 'answered'), { shows: 'gone' });
  assert.equal(pageLookup(SWITCHED_OFF, route('kept'), 'answered').shows, 'page', 'the other page stays');
  // Its read, where the page still showed from the list before: gone too.
  const read = recorded('discover-off');
  assert.equal(read.status, 404);
  assert.deepEqual(shownFor('page', { phase: 'failed', status: read.status }, 'Sample addon', true), { shows: 'gone' });
  // The addon removed: the list names none of its contributions.
  const removed = LIST.filter((c) => c.addon !== 'sample');
  for (const key of ['discover', 'kept', 'title']) assert.deepEqual(pageLookup(removed, route(key), 'answered'), { shows: 'gone' }, key);
  // A server that offers no list any more.
  assert.deepEqual(pageLookup([], route('discover'), 'off'), { shows: 'gone' });
  // A contribution that is no page, however the address names it.
  for (const known of ['waiting', 'answered'] as const) {
    assert.deepEqual(pageLookup(LIST, route('find'), known), { shows: 'gone' }, known);
    assert.deepEqual(pageLookup(LIST, route('about'), known), { shows: 'gone' }, known);
  }
  // Another addon's page of the same key.
  assert.deepEqual(pageLookup(LIST, route('discover', {}, 'other'), 'answered'), { shows: 'gone' });
});

/**
 * A tab as a browser keeps it: its entries, each an address with its state,
 * the page the browser came from, and how its document was loaded. A page
 * opened loads a document; the app's own pushState adds an entry in the
 * same one; back moves one entry, and nothing at the first. An addon's page
 * marks its entry as it shows, and leaves as AddonPage.tsx does.
 */
function tab(base = '') {
  const ORIGIN = 'https://media.example';
  type Entry = { url: string; state: unknown; referrer: string; loadedAt: string; navigation: string };
  const entries: Entry[] = [];
  let at = -1;
  const abs = (address: string) => (/^https?:/.test(address) ? address : ORIGIN + address);
  const path = () => {
    const u = new URL(entries[at].url);
    return u.pathname + u.search;
  };
  const entry = (): PageEntry => {
    const e = entries[at];
    return { state: e.state, referrer: e.referrer, here: e.url, base, loadedAt: e.loadedAt, navigation: e.navigation, entries: entries.length };
  };
  const show = () => {
    if (!new URL(entries[at].url).pathname.startsWith(`${base}/addon/`)) return;
    const marked = markedEntry(entry());
    if (marked) entries[at].state = marked;
  };
  const t = {
    /** A document loaded at `address`, from the page `from`. */
    open(address: string, from = '') {
      entries.splice(at + 1);
      entries.push({ url: abs(address), state: null, referrer: from ? abs(from) : '', loadedAt: new URL(abs(address)).pathname, navigation: 'navigate' });
      at++;
      show();
      return t;
    },
    /** The app's own pushState, as the rail's does: an entry, no document. */
    push(address: string) {
      const doc = entries[at];
      entries.splice(at + 1);
      entries.push({ ...doc, url: abs(address), state: {} });
      at++;
      return t;
    },
    back() {
      if (at > 0) {
        at--;
        entries[at] = { ...entries[at], navigation: 'back_forward' };
        show();
      }
      return t;
    },
    reload() {
      entries[at] = { ...entries[at], navigation: 'reload' };
      show();
      return t;
    },
    /** The page leaves - its back arrow, or the page gone: where it ends. */
    leave(): string {
      if (backStep(entry()) === 'back') {
        const was = at;
        t.back();
        return at === was ? 'nowhere: back did nothing' : `back to ${path()}`;
      }
      entries[at] = { url: abs(`${base}/`), state: null, referrer: entries[at].url, loadedAt: `${base}/`, navigation: 'navigate' };
      return `home, in place of the page (${entries.length} entries)`;
    },
    get length() {
      return entries.length;
    },
    get entry() {
      return entry();
    },
    get path() {
      return path();
    },
  };
  return t;
}

test('19.C11: back goes one step back where a page of the app opened the page, also after a reload', () => {
  const t = tab().open('/search?q=el').open('/addon/sample/discover', '/search?q=el');
  assert.equal(reachedFromApp(t.entry), true);
  t.reload();
  assert.equal(t.leave(), 'back to /search?q=el');
  // From a page of the app to another of the addon's.
  const u = tab().open('/').open('/addon/sample/kept', '/').open('/addon/sample/title?id=4&kind=movie', '/addon/sample/kept');
  assert.equal(u.leave(), 'back to /addon/sample/kept');
  // Under a base path, a page of the app is one under it.
  const v = tab('/media').open('/media/').open('/media/addon/sample/kept', '/media/');
  assert.equal(v.leave(), 'back to /media/');
});

test('19.C11: a tab opened on a page, its row opened, then back: the back arrow goes home, never nowhere', () => {
  const t = tab().open('/addon/sample/kept').open('/addon/sample/title?id=4&kind=movie', '/addon/sample/kept').back();
  assert.equal(t.path, '/addon/sample/kept');
  // history.length says two, but the entry after this one is no way back.
  assert.equal(t.length, 2);
  assert.equal(t.leave(), 'home, in place of the page (2 entries)');
});

test("19.C11: the tab's first page, switched off as the person comes back to it, goes home", () => {
  // Opened first in the tab; the rail took the person home in the same
  // document; back to the page, which is gone now.
  const t = tab().open('/addon/sample/discover').push('/').back();
  assert.equal(t.path, '/addon/sample/discover');
  assert.equal(t.length, 2);
  assert.equal(t.leave(), 'home, in place of the page (2 entries)');
});

test("19.C11: a page opened from another site's goes home, never back out of the app", () => {
  const t = tab().open('https://elsewhere.example/a-list').open('/addon/sample/discover', 'https://elsewhere.example/a-list');
  assert.equal(reachedFromApp(t.entry), false);
  assert.equal(t.leave(), 'home, in place of the page (2 entries)');
  // A path of the same site that is not the app's.
  const u = tab('/media').open('/other/').open('/media/addon/sample/discover', '/other/');
  assert.equal(u.leave(), 'home, in place of the page (2 entries)');
});

test('19.C11: whatever is in doubt is not reached from the app', () => {
  const page = 'https://media.example/addon/sample/discover';
  const e = (over: Partial<PageEntry>): PageEntry => ({
    state: null,
    referrer: 'https://media.example/search?q=el',
    here: page,
    base: '',
    loadedAt: '/addon/sample/discover',
    navigation: 'navigate',
    entries: 2,
    ...over,
  });
  assert.equal(reachedFromApp(e({})), true);
  // A tab or window of its own, opened from a page of the app.
  assert.equal(reachedFromApp(e({ entries: 1 })), false);
  // The app put the page in a document loaded for another address, as after a sign-in's return.
  assert.equal(reachedFromApp(e({ loadedAt: '/auth/callback' })), false);
  // A reload, or a step back, to an entry that keeps nothing; no page came before; one that can't be read.
  for (const navigation of ['reload', 'back_forward']) assert.equal(reachedFromApp(e({ navigation })), false, navigation);
  for (const referrer of ['', 'not an address', 'http://media.example/search']) assert.equal(reachedFromApp(e({ referrer })), false, referrer);
  // What the entry keeps wins, either way.
  assert.equal(reachedFromApp(e({ state: { [REACHED_FROM_APP]: false } })), false);
  assert.equal(reachedFromApp(e({ referrer: '', state: { [REACHED_FROM_APP]: true } })), true);
  // A state of another kind keeps nothing: the page the browser came from says it.
  assert.equal(reachedFromApp(e({ state: { [REACHED_FROM_APP]: 'yes' } })), true);
  assert.equal(backStep(e({})), 'back');
  assert.equal(backStep(e({ entries: 1 })), 'home');
});

test("19.C11: a page's entry keeps how it was reached once, with the rest of its state", () => {
  const e: PageEntry = { state: { other: 1 }, referrer: '', here: 'https://media.example/addon/sample/kept', base: '', loadedAt: '/addon/sample/kept', navigation: 'navigate', entries: 1 };
  assert.deepEqual(markedEntry(e), { other: 1, [REACHED_FROM_APP]: false });
  assert.equal(markedEntry({ ...e, state: { [REACHED_FROM_APP]: true } }), null);
  for (const state of [null, 'text', [1], 7]) assert.deepEqual(markedEntry({ ...e, state }), { [REACHED_FROM_APP]: false }, String(state));
});

test("19.C11: a page's blocks come after its first 0.4 seconds, and never once the page went", () => {
  assert.equal(BLOCKS_AFTER_MS, 400);
  const c = clock();
  let shown = 0;
  blocksAfter(c.timers, BLOCKS_AFTER_MS, () => shown++);
  c.tick(399);
  assert.equal(shown, 0);
  c.tick(1);
  assert.equal(shown, 1);
  c.tick(10_000);
  assert.equal(shown, 1, 'once');

  // The page left, or the list answered, before: nothing after it.
  const d = clock();
  let late = 0;
  const stop = blocksAfter(d.timers, BLOCKS_AFTER_MS, () => late++);
  d.tick(200);
  stop();
  assert.equal(d.pending, 0, 'its timer goes with it');
  d.tick(1000);
  assert.equal(late, 0);

  // A clock that runs a timer it was told to clear: the stop holds anyway.
  const runs: (() => void)[] = [];
  let ran = 0;
  const stubborn = blocksAfter({ setTimeout: (run) => runs.push(run), clearTimeout: () => {} }, BLOCKS_AFTER_MS, () => ran++);
  stubborn();
  runs.forEach((run) => run());
  assert.equal(ran, 0);
});

// ─── the avatar's menu ───────────────────────────────────────────────────────

test("19.C11: the avatar's menu has the pages of the list, four at the most, each with its palette icon, else the puzzle", () => {
  const pages = pagesInMenu(LIST);
  assert.deepEqual(
    pages.map((c) => [c.key, c.icon]),
    [
      ['discover', 'globe'],
      ['kept', 'list-video'],
    ],
  );
  assert.equal(menuItemName(pages[0]), 'discover · Sample addon', 'its title, then the addon');
  assert.deepEqual(pagesInMenu(SWITCHED_OFF).map((c) => c.key), ['kept'], 'a page switched off leaves the menu');
  assert.deepEqual(pagesInMenu([]), [], 'no group where no page is offered');
  assert.deepEqual(pagesInMenu(LIST.filter((c) => c.addon !== 'sample')), [], 'nor where its addon was removed');

  // Six pages offered, with icons in and out of the palette: four shown, in
  // the order of the list; a name outside the palette is the puzzle.
  const raw = {
    schema: 1,
    contributions: [
      ['a', 'tv'],
      ['b', 'glyph:star'],
      ['c', 'no-such-icon'],
      ['d', 'ListVideo'],
      ['e', 'radar'],
      ['f', 'globe'],
    ].map(([key, icon]) => ({ addon: 'other', addonTitle: 'Other', key, slot: 'page', template: 'rows', title: `page ${key}`, icon })),
  };
  const six = contributionListOf(raw);
  assert.ok(six);
  const menu = pagesInMenu([...LIST.filter((c) => c.slot !== 'page'), ...six.contributions]);
  assert.deepEqual(
    menu.map((c) => [c.key, c.icon]),
    [
      ['a', 'tv'],
      ['b', 'puzzle'],
      ['c', 'puzzle'],
      ['d', 'list-video'],
    ],
  );
  for (const c of menu) assert.ok((SLOT_ICON_NAMES as readonly string[]).includes(c.icon));
  // The limit is the menu's own too, whatever list it is handed.
  const many: Contribution[] = Array.from({ length: 6 }, (_, i) => ({ ...sample('discover'), key: `p${i}` }));
  assert.equal(pagesInMenu(many).length, 4);
  // Never a page for one thing, a group or a section.
  for (const c of pagesInMenu(LIST)) assert.equal(c.slot, 'page');
});

test("19.C11: a phone's bar names a page by the addon and its title, and a page for one thing by the addon alone", () => {
  assert.deepEqual(barName(sample('discover')), { addon: 'Sample addon', title: 'discover' });
  assert.deepEqual(barName(sample('kept')), { addon: 'Sample addon', title: 'kept' });
  assert.deepEqual(barName(sample('title')), { addon: 'Sample addon', title: '' });
});
