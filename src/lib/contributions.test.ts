// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CONTRIBUTIONS_LIST_URL,
  CONTRIBUTIONS_POLL_MS,
  CONTRIBUTIONS_SCHEMA,
  CUT,
  LIST_TITLE_LIMIT,
  NO_CONTRIBUTIONS,
  SLOT_LIMITS,
  STORED_PREFIX,
  contributionListOf,
  contributionsStore,
  findContribution,
  inSlot,
  listHeaders,
  storedList,
  type ContributionsParts,
  type ListAnswer,
} from './contributions.ts';
import { featuresFrom } from './runtimeConfig.ts';

// What the server's addons add to the app (docs/chino, addons in the apps,
// 19.8), against what portal-api answered with the sample addon installed
// (harness/recorded/, harness/record.mjs).

function recorded(name: string): { status: number; headers: Record<string, string>; body: unknown } {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}

const LIST = recorded('list');
const UNCHANGED = recorded('list-unchanged');
const TAG = LIST.headers.etag;

/** A bearer of `sub`, as subjectOf reads it. */
function bearer(sub: string): string {
  const payload = Buffer.from(JSON.stringify({ sub })).toString('base64url');
  return `h.${payload}.s`;
}

class Local {
  map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

/** A promise and its settling, for answers the test gives when it wants. */
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const ok = (body: unknown = LIST.body, tag = TAG): ListAnswer => ({ status: 200, tag, body });

function setup(over: Partial<ContributionsParts> & { answers?: (ListAnswer | Error)[] } = {}) {
  const local = (over.local as Local | undefined) ?? new Local();
  const asked: { bearer: string; tag: string | null }[] = [];
  const answers = over.answers ?? [ok()];
  let offered = true;
  let current: string | null = bearer('anna');
  let tabSub: string | null = 'anna';
  // The browser's sign-in: the tab's account's unless a test says otherwise.
  let browser: string | null | undefined;
  // The tab loads anew for another account (auth/tabAccount.ts): it writes nothing from then on.
  let leaving = false;
  const store = contributionsStore({
    offered: () => offered,
    bearer: () => current,
    mayRead: (b) => !leaving && (tabSub === null || b === bearer(tabSub)),
    browserSubject: () => (browser === undefined ? tabSub : browser),
    fetch: async (b, tag) => {
      asked.push({ bearer: b, tag });
      const next = answers.length > 1 ? answers.shift()! : answers[0];
      if (next instanceof Error) throw next;
      return next;
    },
    local,
    ...over,
  });
  return {
    store,
    local,
    asked,
    answers,
    setOffered: (v: boolean) => (offered = v),
    signIn: (sub: string | null) => {
      current = sub ? bearer(sub) : null;
      tabSub = sub;
    },
    renew: (sub: string) => (current = bearer(sub)),
    setBrowser: (sub: string | null) => (browser = sub),
    leave: () => (leaving = true),
  };
}

const keys = (s: { contributions: readonly { addon: string; key: string }[] }) => s.contributions.map((c) => `${c.addon}/${c.key}`);
const SAMPLE = ['sample/find', 'sample/about', 'sample/more', 'sample/discover', 'sample/kept', 'sample/title'];

test('19.C7: features.extensions is on only where /api/config says true', () => {
  assert.equal(featuresFrom({ features: { extensions: true } }).extensions, true);
  for (const raw of [{}, { features: {} }, { features: { extensions: 'true' } }, { features: { extensions: 1 } }, null]) {
    assert.equal(featuresFrom(raw).extensions, false, JSON.stringify(raw));
  }
});

test('19.C7: where the server does not say features.extensions, nothing is asked and nothing shows, a copy kept or not', async () => {
  const t = setup();
  t.setOffered(false);
  await t.store.read();
  assert.equal(t.asked.length, 0);
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
  // Even with a copy kept from a server that offered it before.
  t.local.setItem(STORED_PREFIX + 'anna', JSON.stringify({ tag: TAG, list: LIST.body }));
  assert.deepEqual(keys(t.store.state()), []);
  await t.store.read();
  assert.equal(t.asked.length, 0);
  // That copy goes at the read: the browser keeps no list the server doesn't offer.
  assert.equal(storedList(t.local, 'anna'), null);
  t.setOffered(true);
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
});

test('19.C7: the list is asked with the highest schema the web knows, the bearer in its header and the languages', () => {
  assert.equal(CONTRIBUTIONS_SCHEMA, 1);
  assert.equal(CONTRIBUTIONS_LIST_URL, '/api/portal/contributions/chino?schema=1');
  assert.equal(CONTRIBUTIONS_POLL_MS, 300_000);
  assert.deepEqual(listHeaders('tok', null, 'de-CH, de;q=0.9'), {
    Accept: 'application/json',
    Authorization: 'Bearer tok',
    'Accept-Language': 'de-CH, de;q=0.9',
  });
  assert.equal(listHeaders('tok', TAG, '')['If-None-Match'], TAG);
  assert.equal('Accept-Language' in listHeaders('tok', TAG, ''), false);
});

test('19.C7: the sample addon\'s list reads whole, in the order portal-api gives it', async () => {
  const t = setup();
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
  await t.store.read();
  assert.deepEqual(t.asked, [{ bearer: bearer('anna'), tag: null }]);
  const s = t.store.state();
  assert.deepEqual(keys(s), SAMPLE);
  assert.equal(s.readAt, (LIST.body as { readAt: string }).readAt);
  const discover = findContribution(s.contributions, 'sample', 'discover');
  assert.deepEqual(discover, {
    addon: 'sample',
    addonTitle: 'Sample addon',
    key: 'discover',
    slot: 'page',
    template: 'rows',
    title: 'discover',
    icon: 'globe',
  });
  assert.equal(findContribution(s.contributions, 'sample', 'kept')?.icon, 'list-video');
  assert.equal(findContribution(s.contributions, 'sample', 'title')?.title, '');
  assert.deepEqual(inSlot(s.contributions, 'title.section').map((c) => c.template), ['facts', 'cards']);
  assert.equal(findContribution(s.contributions, 'other', 'discover'), null);
  // The same object while nothing changed.
  assert.equal(t.store.state(), s);
});

test('19.C7: the list is kept for the account with its tag, drawn at once after a reload, and a 304 keeps it', async () => {
  const t = setup({ answers: [ok(), { status: UNCHANGED.status }] });
  await t.store.read();
  const copy = storedList(t.local, 'anna');
  assert.equal(copy?.tag, TAG);
  assert.deepEqual(copy?.list.contributions.map((c) => c.key), SAMPLE.map((k) => k.split('/')[1]));

  // The tab loads anew: the copy draws before anything is asked.
  const again = setup({ local: t.local, answers: [{ status: 304 }] });
  assert.deepEqual(keys(again.store.state()), SAMPLE);
  await again.store.read();
  assert.deepEqual(again.asked, [{ bearer: bearer('anna'), tag: TAG }]);
  assert.deepEqual(keys(again.store.state()), SAMPLE);
  assert.equal(storedList(again.local, 'anna')?.tag, TAG);
});

test('19.C7: an answer that differs corrects what shows, and replaces the copy and its tag', async () => {
  const body = LIST.body as { contributions: unknown[] };
  const fewer = { ...body, contributions: body.contributions.slice(0, 2), readAt: '2026-12-10T18:05:00Z' };
  const t = setup({ answers: [ok(), ok(fewer, '"other"')] });
  await t.store.read();
  await t.store.read();
  assert.deepEqual(t.asked.map((a) => a.tag), [null, TAG]);
  assert.deepEqual(keys(t.store.state()), ['sample/find', 'sample/about']);
  assert.equal(t.store.state().readAt, '2026-12-10T18:05:00Z');
  assert.equal(storedList(t.local, 'anna')?.tag, '"other"');
});

test('19.C7: a contribution whose slot or template the web doesn\'t know is left out whole, and an unknown field is ignored', () => {
  const list = contributionListOf({
    schema: 1,
    readAt: '2026-12-10T18:00:00Z',
    contributions: [
      { addon: 'sample', addonTitle: 'Sample addon', key: 'find', slot: 'search.group', template: 'cards', title: 'open titles', icon: '', colour: 'red' },
      { addon: 'sample', key: 'row', slot: 'home.row', template: 'cards', title: 'a row on home' },
      { addon: 'sample', key: 'map', slot: 'page', template: 'map', title: 'a map' },
      { addon: 'sample', key: 'facts', slot: 'search.group', template: 'facts', title: 'facts in search' },
      { addon: 'sample', key: 'untitled', slot: 'page', template: 'list', title: '' },
      { addon: 'Sample!', key: 'bad', slot: 'page', template: 'list', title: 'bad addon' },
      { addon: 'sample', key: '../x', slot: 'page', template: 'list', title: 'bad key' },
      { addon: 'sample', addonTitle: 'Sample addon', key: 'find', slot: 'search.group', template: 'cards', title: 'twice' },
      'no contribution',
      null,
    ],
    newer: [{ addon: 'sample', key: 'later' }],
    somethingNew: true,
  });
  assert.ok(list);
  assert.deepEqual(list.contributions, [
    { addon: 'sample', addonTitle: 'Sample addon', key: 'find', slot: 'search.group', template: 'cards', title: 'open titles', icon: 'puzzle' },
  ]);
  // What needs a newer schema is named, and drawn nowhere.
  assert.deepEqual(list.newer, [{ addon: 'sample', key: 'later' }]);
});

test('19.C7: an answer of a newer schema than the web asked with is not read: what shows stays', async () => {
  assert.equal(contributionListOf({ schema: 2, contributions: [] }), null);
  assert.equal(contributionListOf({ schema: 0, contributions: [] }), null);
  assert.equal(contributionListOf({ contributions: [] }), null);
  assert.equal(contributionListOf([]), null);
  const t = setup({ answers: [ok(), ok({ ...(LIST.body as object), schema: 2 }, '"two"')] });
  await t.store.read();
  await t.store.read();
  assert.deepEqual(keys(t.store.state()), SAMPLE);
  assert.equal(storedList(t.local, 'anna')?.tag, TAG);
});

test('19.C7: of a slot, as many as the web shows of all addons: two groups, three sections, four pages', () => {
  // 19.3.5's numbers, pinned as the chapter writes them.
  assert.deepEqual({ ...SLOT_LIMITS }, { 'search.group': 2, 'title.section': 3, page: 4 });
  const c = (addon: string, key: string, slot: string, template: string) => ({ addon, key, slot, template, title: key });
  const list = contributionListOf({
    schema: 1,
    contributions: [
      c('a', 'g1', 'search.group', 'cards'),
      c('b', 'g2', 'search.group', 'cards'),
      c('c', 'g3', 'search.group', 'cards'),
      ...['s1', 's2', 's3', 's4'].map((k) => c('a', k, 'title.section', 'facts')),
      ...['p1', 'p2', 'p3', 'p4', 'p5'].map((k) => c('b', k, 'page', 'list')),
      ...['d1', 'd2', 'd3', 'd4', 'd5'].map((k) => c('c', k, 'detail', 'detail')),
    ],
  });
  assert.deepEqual(
    list?.contributions.map((x) => x.key),
    ['g1', 'g2', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'p4', 'd1', 'd2', 'd3', 'd4', 'd5'],
  );
});

test('19.C7: signing out drops the list at once, kept or shown, and a read still out keeps nothing', async () => {
  const slow = later<ListAnswer>();
  let calls = 0;
  const t = setup({
    fetch: async () => {
      calls++;
      return calls === 1 ? ok() : slow.promise;
    },
  });
  await t.store.read();
  assert.deepEqual(keys(t.store.state()), SAMPLE);
  const out = t.store.read();
  t.store.forget('anna');
  assert.equal(storedList(t.local, 'anna'), null);
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
  slow.resolve(ok());
  await out;
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
  assert.equal(storedList(t.local, 'anna'), null);
});

test('19.C7: another account\'s list never shows, and keeping one account\'s list drops any other\'s', async () => {
  const t = setup();
  await t.store.read();
  assert.ok(storedList(t.local, 'anna'));
  // The tab's bearer is another account's than the tab was loaded for: no read, nothing shown.
  t.renew('ben');
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
  await t.store.read();
  assert.equal(t.asked.length, 1);
  // A tab loaded for ben reads and keeps ben's, and anna's copy goes.
  t.signIn('ben');
  await t.store.read();
  assert.deepEqual(keys(t.store.state()), SAMPLE);
  assert.ok(storedList(t.local, 'ben'));
  assert.equal(storedList(t.local, 'anna'), null);
  assert.deepEqual([...t.local.map.keys()], [STORED_PREFIX + 'ben']);
});

test('19.C7: while the server can\'t be reached nothing shows, the copy stays, and the next answer shows again', async () => {
  const t = setup({ answers: [ok(), new TypeError('Failed to fetch'), { status: 304 }] });
  await t.store.read();
  let changes = 0;
  t.store.subscribe(() => changes++);
  await t.store.read();
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
  assert.ok(changes > 0);
  assert.equal(storedList(t.local, 'anna')?.tag, TAG);
  await t.store.read();
  assert.deepEqual(keys(t.store.state()), SAMPLE);
});

test('19.C7: a read the server answered with an error keeps what shows; a 404 is no list at all', async () => {
  const t = setup({ answers: [ok(), { status: 500 }, { status: 401 }, { status: 429 }, { status: 0 }] });
  await t.store.read();
  for (let i = 0; i < 4; i++) {
    await t.store.read();
    assert.deepEqual(keys(t.store.state()), SAMPLE);
  }
  const gone = setup({ answers: [ok(), { status: 404 }] });
  await gone.store.read();
  await gone.store.read();
  assert.equal(gone.store.state(), NO_CONTRIBUTIONS);
  assert.equal(storedList(gone.local, 'anna'), null);
});

test('19.C7: the answer of the read asked last is the one kept, whichever comes first', async () => {
  const first = later<ListAnswer>();
  const second = later<ListAnswer>();
  let calls = 0;
  const t = setup({ fetch: async () => (++calls === 1 ? first.promise : second.promise) });
  const a = t.store.read();
  const b = t.store.read();
  const body = LIST.body as { contributions: unknown[] };
  second.resolve(ok({ ...body, contributions: body.contributions.slice(0, 1) }, '"second"'));
  await b;
  first.resolve(ok());
  await a;
  assert.deepEqual(keys(t.store.state()), ['sample/find']);
  assert.equal(storedList(t.local, 'anna')?.tag, '"second"');
});

test('19.C7: another tab\'s list is followed, and an account that left in another tab leaves this one too', async () => {
  const t = setup();
  await t.store.read();
  const body = LIST.body as { contributions: unknown[] };
  t.store.heard(STORED_PREFIX + 'anna', JSON.stringify({ tag: '"t2"', list: { ...body, contributions: body.contributions.slice(3) } }));
  assert.deepEqual(keys(t.store.state()), ['sample/discover', 'sample/kept', 'sample/title']);
  t.local.removeItem(STORED_PREFIX + 'anna');
  t.store.heard(STORED_PREFIX + 'anna', null);
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
  // Other keys of the browser change nothing.
  t.store.heard('chino:settings:v1', '{}');
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
});

test('19.C7: before anyone is signed in nothing is asked', async () => {
  const t = setup();
  t.signIn(null);
  await t.store.read();
  assert.equal(t.asked.length, 0);
  assert.equal(t.store.state(), NO_CONTRIBUTIONS);
});

// Read from the source, as the other wiring tests read theirs: this sees that
// the calls are there, not what they do once bound in a browser.
test('19.C7: the app asks once signed in, when the tab is shown again and every five minutes while shown, only where the server offers it', () => {
  const src = (...p: string[]) => readFileSync(new URL(`../${p.join('/')}`, import.meta.url), 'utf8');
  const gate = src('auth', 'AuthGate.tsx');
  assert.match(gate, /useCatalogEvents\(\);(\s*\/\/[^\n]*)*\s*useContributionsReading\(\);/);
  const hook = src('hooks', 'useContributions.ts');
  // Signed in: one read, which asks nothing and drops a copy where the server doesn't offer the list.
  assert.match(hook, /if \(!signedIn\) return;\s*void store\.read\(\);\s*if \(!extensionsOffered\(\)\) return;/);
  // Every five minutes while shown, counted again from a read at a show.
  assert.match(hook, /timer = window\.setInterval\(\(\) => \{\s*if \(shown\(\)\) void store\.read\(\);\s*\}, CONTRIBUTIONS_POLL_MS\);/);
  assert.match(hook, /every\(\);\s*const onShow = \(\) => \{\s*if \(!shown\(\)\) return;\s*void store\.read\(\);\s*every\(\);\s*\};/);
  assert.match(hook, /document\.addEventListener\('visibilitychange', onShow\);/);
  // Another tab's copy and its sign-out are heard.
  assert.match(hook, /window\.addEventListener\('storage', \(e\) => store\.heard\(e\.key, e\.newValue\)\);/);
  assert.match(hook, /browserSubject: \(\) => subjectOf\(storedAccessToken\(\)\)/);
  assert.match(hook, /fetch\(CONTRIBUTIONS_LIST_URL, \{ headers: listHeaders\(b, tag, languages\(\)\) \}\)/);
  assert.match(hook, /mayRead: \(b\) => tabMayWrite\(b\)/);
});

test('19.C7: a title and an addon\'s name are plain text, cut at 40 characters with "…"', () => {
  const steer = String.fromCodePoint(0x202e);
  const list = contributionListOf({
    schema: 1,
    contributions: [
      { addon: 'sample', addonTitle: `Sample${steer} addon`, key: 'find', slot: 'search.group', template: 'cards', title: 'x'.repeat(5000) },
      { addon: 'sample', addonTitle: 'A'.repeat(41), key: 'kept', slot: 'page', template: 'list', title: `kept${String.fromCodePoint(0x0a)}titles` },
      { addon: 'sample', key: 'blank', slot: 'page', template: 'list', title: String.fromCodePoint(0x200f, 0x2028) },
    ],
  });
  assert.equal(LIST_TITLE_LIMIT, 40);
  const [find, kept, ...rest] = list!.contributions;
  assert.equal(find.addonTitle, 'Sample  addon');
  assert.equal(find.title, 'x'.repeat(39) + CUT);
  assert.equal(Array.from(find.title).length, 40);
  assert.equal(kept.addonTitle, 'A'.repeat(39) + CUT);
  assert.equal(kept.title, 'kept titles');
  // A title of nothing but what would steer it is none: the page is left out.
  assert.deepEqual(rest, []);
});

test('19.C7: a tab whose account was signed out in another tab keeps no copy, and drops none of the account signed in since', async () => {
  // Two tabs of one browser share its localStorage; a change in one is a storage event in the other.
  const map = new Map<string, string>();
  const tabs: { id: number; heard: (k: string | null, v: string | null) => void }[] = [];
  let browser: string | null = 'anna';
  const view = (id: number) => ({
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
      tabs.filter((x) => x.id !== id).forEach((x) => x.heard(k, v));
    },
    removeItem: (k: string) => {
      if (!map.delete(k)) return;
      tabs.filter((x) => x.id !== id).forEach((x) => x.heard(k, null));
    },
  });
  const asked: number[] = [];
  const tab = (id: number, sub: string) => {
    const store = contributionsStore({
      offered: () => true,
      bearer: () => bearer(sub),
      mayRead: (b) => b === bearer(sub),
      browserSubject: () => browser,
      fetch: async () => {
        asked.push(id);
        return ok();
      },
      local: view(id),
    });
    tabs.push({ id, heard: (k, v) => store.heard(k, v) });
    return store;
  };
  // Tab 1 and tab 2 are open as anna.
  const one = tab(1, 'anna');
  const two = tab(2, 'anna');
  await one.read();
  assert.deepEqual(keys(two.state()), SAMPLE);
  // In tab 2 anna signs out, and ben signs in; tab 2 loads anew for him and keeps his list.
  browser = null;
  two.forget('anna');
  assert.equal(one.state(), NO_CONTRIBUTIONS);
  browser = 'ben';
  const twoBen = tab(3, 'ben');
  await twoBen.read();
  assert.deepEqual([...map.keys()], [STORED_PREFIX + 'ben']);
  // Tab 1, shown again, still holds anna's sign-in in memory: it asks nothing, and writes nothing back.
  await one.read();
  assert.deepEqual(asked, [1, 3]);
  assert.deepEqual([...map.keys()], [STORED_PREFIX + 'ben']);
  assert.equal(one.state(), NO_CONTRIBUTIONS);
  assert.deepEqual(keys(twoBen.state()), SAMPLE);
});

test('19.C7: a read still out when the tab leaves its account, or the browser signs it out, keeps nothing', async () => {
  for (const leave of ['tab', 'browser'] as const) {
    const slow = later<ListAnswer>();
    const t = setup({ fetch: async () => slow.promise });
    const out = t.store.read();
    if (leave === 'tab') t.leave();
    else t.setBrowser('ben');
    slow.resolve(ok());
    await out;
    assert.equal(storedList(t.local, 'anna'), null, leave);
    if (leave === 'browser') assert.equal(t.store.state(), NO_CONTRIBUTIONS);
  }
  // Nor does a 404 drop a copy for it.
  const t = setup({ answers: [ok(), { status: 404 }] });
  await t.store.read();
  t.setBrowser(null);
  await t.store.read();
  assert.ok(storedList(t.local, 'anna'));
});

test("19.C11: what the tab knows of the list: waiting until a read answers, then answered; why where none could be read; an error after keeps it answered", async () => {
  // Answered with the list, with an unchanged one, or with none.
  for (const answer of [ok(), { status: 304 }, { status: 404 }] as ListAnswer[]) {
    const t = setup({ answers: [answer] });
    assert.equal(t.store.known(), 'waiting', `${answer.status} before`);
    await t.store.read();
    assert.equal(t.store.known(), 'answered', `${answer.status} after`);
  }
  // A copy kept in the browser shows, but is not yet this tab's answer.
  {
    const local = new Local();
    local.setItem(STORED_PREFIX + 'anna', JSON.stringify({ tag: TAG, list: LIST.body }));
    const t = setup({ local, answers: [{ status: 502 }] });
    assert.deepEqual(keys(t.store.state()), SAMPLE);
    assert.equal(t.store.known(), 'waiting');
  }
  // The server out of reach, then answering.
  {
    const t = setup({ answers: [new Error('offline'), ok()] });
    await t.store.read();
    assert.equal(t.store.known(), 'unreachable');
    await t.store.read();
    assert.equal(t.store.known(), 'answered');
  }
  // An error before any answer is its case; a list that isn't one is the server's.
  for (const [answer, known] of [
    [{ status: 502 }, 'server'],
    [{ status: 500 }, 'server'],
    [{ status: 403 }, 'no-access'],
    [{ status: 429 }, 'busy'],
    [{ status: 200, tag: '"x"', body: { not: 'a list' } }, 'server'],
  ] as [ListAnswer, string][]) {
    const t = setup({ answers: [answer, ok()] });
    await t.store.read();
    assert.equal(t.store.known(), known, String(answer.status));
    await t.store.read();
    assert.equal(t.store.known(), 'answered', `${answer.status}, then the list`);
  }
  // Once answered, an error keeps what shows, and what is known.
  {
    const t = setup({ answers: [ok(), { status: 502 }] });
    await t.store.read();
    await t.store.read();
    assert.equal(t.store.known(), 'answered');
    assert.deepEqual(keys(t.store.state()), SAMPLE);
  }
  // Out of reach after an answer: nothing shows until one comes again.
  {
    const t = setup({ answers: [ok(), new Error('offline')] });
    await t.store.read();
    await t.store.read();
    assert.equal(t.store.known(), 'unreachable');
  }
});

test("19.C11: the list known from another tab of the browser counts; an account that left, a server that offers none, a tab signed out do not", async () => {
  const t = setup();
  t.store.heard(STORED_PREFIX + 'anna', JSON.stringify({ tag: TAG, list: LIST.body }));
  assert.equal(t.store.known(), 'answered');
  t.store.heard(STORED_PREFIX + 'anna', null);
  assert.equal(t.store.known(), 'waiting', 'signed out in another tab');
  await t.store.read();
  assert.equal(t.store.known(), 'answered');
  t.store.forget('anna');
  assert.equal(t.store.known(), 'waiting', 'the account left here');
  await t.store.read();
  t.store.heard(null, null);
  assert.equal(t.store.known(), 'waiting', 'the browser\'s storage cleared');
  t.setOffered(false);
  assert.equal(t.store.known(), 'off');
  t.setOffered(true);
  t.signIn(null);
  assert.equal(t.store.known(), 'waiting', 'no account in the tab');
  // Another account's answer is not this one's.
  const u = setup();
  await u.store.read();
  u.signIn('ben');
  assert.equal(u.store.known(), 'waiting');
});

test("19.C13: the browser's sign-in is the tab's account only while it names that account, and the tab holds one of its bearers", () => {
  const t = setup();
  assert.equal(t.store.browserIsTab(), true);
  // Another tab signed in as another account, or signed out.
  t.setBrowser('ben');
  assert.equal(t.store.browserIsTab(), false);
  t.setBrowser(null);
  assert.equal(t.store.browserIsTab(), false);
  t.setBrowser('anna');
  assert.equal(t.store.browserIsTab(), true);
  // The tab holds a bearer of another account (a renewal, before it loads anew), or none.
  t.renew('ben');
  assert.equal(t.store.browserIsTab(), false);
  t.signIn(null);
  assert.equal(t.store.browserIsTab(), false);
  // The tab loading anew for another account.
  const u = setup();
  u.leave();
  assert.equal(u.store.browserIsTab(), false);
});
