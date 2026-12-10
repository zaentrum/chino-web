// What settings say the server's addons add (docs/chino, addons in the apps,
// 19.10, figure 19.21; 19.C14), against the person's list of contributions as
// portal-api answered it with the sample addon installed
// (harness/recorded/list.json), after an admin switched its page discover off
// (list-discover-off.json), and after every contribution of it was switched
// off (list-none.json).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADDONS_SENTENCE, ADDS, addonsGroup, addsText } from './serverAdds.ts';
import { SETTINGS_WORDS } from './chromeWords.ts';
import {
  STORED_PREFIX,
  contributionListOf,
  contributionsStore,
  type Contribution,
  type ListAnswer,
} from './contributions.ts';

function recorded(name: string): { status: number; headers: Record<string, string>; body: unknown } {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}

function listOf(body: unknown): Contribution[] {
  const list = contributionListOf(body);
  assert.ok(list);
  return list.contributions;
}

const LIST = listOf(recorded('list').body);

/** A contribution of the list's shape, as an addon of another name would have it. */
function other(over: Record<string, unknown>): Record<string, unknown> {
  return { addon: 'requests', addonTitle: 'requests', key: 'find', slot: 'search.group', template: 'cards', title: 'open titles', ...over };
}

/** The recorded list with `more` contributions after the sample's, read as the web reads it. */
function withMore(...more: Record<string, unknown>[]): Contribution[] {
  const body = recorded('list').body as { contributions: unknown[] };
  return listOf({ ...body, contributions: [...body.contributions, ...more] });
}

test('19.C14: the sample addon, by its name, adds search, a title\'s page and pages', () => {
  assert.deepEqual(addonsGroup(LIST), [{ addon: 'sample', name: 'Sample addon', adds: ['search', "a title's page", 'pages'] }]);
  assert.equal(addsText(addonsGroup(LIST)![0].adds), "search · a title's page · pages");
});

test('19.C14: the words of 19.13', () => {
  assert.equal(SETTINGS_WORDS.addons, 'addons');
  assert.equal(ADDONS_SENTENCE, 'What the people who run this server added to the app.');
  assert.deepEqual(ADDS, ['search', "a title's page", 'pages']);
  assert.equal(addsText(['search']), 'search');
  assert.equal(addsText(["a title's page", 'pages']), "a title's page · pages");
  assert.equal(addsText([]), '');
});

test('19.C14: what an addon adds, each once, in the order of 19.13 whatever the order of the list', () => {
  const backwards = [...LIST].reverse();
  assert.deepEqual(addonsGroup(backwards)?.[0].adds, ['search', "a title's page", 'pages']);
  const only = (slot: Contribution['slot']) => addonsGroup(LIST.filter((c) => c.slot === slot))?.[0].adds;
  assert.deepEqual(only('search.group'), ['search']);
  // Two sections on a title's page are one "a title's page".
  assert.equal(LIST.filter((c) => c.slot === 'title.section').length, 2);
  assert.deepEqual(only('title.section'), ["a title's page"]);
  // A page of the addon's own and a page for one thing are both its pages, said once.
  assert.deepEqual(only('page'), ['pages']);
  assert.deepEqual(only('detail'), ['pages']);
  assert.deepEqual(addonsGroup(LIST.filter((c) => c.slot === 'page' || c.slot === 'detail'))?.[0].adds, ['pages']);
  assert.deepEqual(addonsGroup(LIST.filter((c) => c.slot !== 'title.section'))?.[0].adds, ['search', 'pages']);
});

test('19.C14: a page switched off leaves what the addon adds while another page is there', () => {
  const off = listOf(recorded('list-discover-off').body);
  assert.ok(!off.some((c) => c.key === 'discover'));
  assert.deepEqual(addonsGroup(off)?.[0].adds, ['search', "a title's page", 'pages']);
  // Its other pages switched off as well: no pages.
  assert.deepEqual(addonsGroup(off.filter((c) => c.slot !== 'page' && c.slot !== 'detail'))?.[0].adds, ['search', "a title's page"]);
});

test('19.C14: no group while the server has no contribution for the person', () => {
  // Every contribution switched off, as portal-api answered it.
  assert.equal(recorded('list-none').status, 200);
  assert.deepEqual(listOf(recorded('list-none').body), []);
  assert.equal(addonsGroup(listOf(recorded('list-none').body)), null);
  // A list the web can't read, and one of contributions it doesn't draw, show nothing either.
  assert.equal(addonsGroup([]), null);
  assert.equal(addonsGroup(listOf({ schema: 1, contributions: [other({ slot: 'search.empty' }), other({ template: 'map' })] })), null);
});

test('19.C14: each addon its own row, by its name, in the order the list first names them', () => {
  const list = withMore(other({ key: 'requests', slot: 'page', template: 'list', title: 'requests' }), other({}));
  assert.deepEqual(addonsGroup(list), [
    { addon: 'sample', name: 'Sample addon', adds: ['search', "a title's page", 'pages'] },
    { addon: 'requests', name: 'requests', adds: ['search', 'pages'] },
  ]);
  // One named first comes first, though the other's contributions follow.
  const first = listOf({ schema: 1, contributions: [other({}), ...(recorded('list').body as { contributions: unknown[] }).contributions] });
  assert.deepEqual(addonsGroup(first)?.map((r) => r.addon), ['requests', 'sample']);
  // Two addons of one name are two rows, told apart by their keys.
  const twins = withMore(other({ addon: 'sample-two', addonTitle: 'Sample addon' }));
  assert.deepEqual(addonsGroup(twins)?.map((r) => [r.addon, r.name]), [['sample', 'Sample addon'], ['sample-two', 'Sample addon']]);
});

test('19.C14: an addon is named for what the app shows of it: none past the limits of a slot', () => {
  // Two groups in search at the most, of all addons (19.3.5): the third addon's is not shown, nor named.
  const list = withMore(other({}), other({ addon: 'third', addonTitle: 'third' }));
  assert.deepEqual(addonsGroup(list)?.map((r) => r.addon), ['sample', 'requests']);
  // With a page the app shows, it is named for that alone.
  const paged = withMore(other({}), other({ addon: 'third', addonTitle: 'third' }), other({ addon: 'third', key: 'list', slot: 'page', template: 'list', title: 'a list' }));
  assert.deepEqual(addonsGroup(paged)?.find((r) => r.addon === 'third')?.adds, ['pages']);
});

test("19.C14: an addon's name is its plain text, as the list gives it, and its key where it gives none", () => {
  // Pages for one thing, of which the web shows any number.
  const detail = (over: Record<string, unknown>) => other({ key: 'item', slot: 'detail', template: 'detail', title: '', ...over });
  const list = withMore(
    detail({ addon: 'marked', addonTitle: '<b>requests</b> & more' }),
    detail({ addon: 'nameless', addonTitle: '' }),
    detail({ addon: 'long', addonTitle: 'x'.repeat(60) }),
  );
  const names = Object.fromEntries((addonsGroup(list) ?? []).map((r) => [r.addon, r.name]));
  assert.equal(names.marked, '<b>requests</b> & more');
  assert.equal(names.nameless, 'nameless');
  // Cut at the heading's 40 characters, as every other place names it.
  assert.equal(names.long, 'x'.repeat(39) + '…');
});

test("19.C14: two tabs on two accounts: each names its own account's addons alone, and the browser's other account takes hers away", async () => {
  const bearer = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`;
  const map = new Map<string, string>();
  // localStorage, shared by the browser's tabs: each change is heard by the
  // other tabs as a storage event, as a browser fires them.
  const local = {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
      heard.push([k, v]);
    },
    removeItem: (k: string) => {
      map.delete(k);
      heard.push([k, null]);
    },
  };
  let heard: [string, string | null][] = [];
  const deliver = (to: ReturnType<typeof tab>) => {
    for (const [k, v] of heard) to.heard(k, v);
    heard = [];
  };
  let browser = 'anna';
  const tab = (sub: string, body: unknown) =>
    contributionsStore({
      offered: () => true,
      bearer: () => bearer(sub),
      mayRead: (b) => b === bearer(sub),
      browserSubject: () => browser,
      fetch: async (): Promise<ListAnswer> => ({ status: 200, tag: `"${sub}"`, body }),
      local,
    });
  const group = (store: ReturnType<typeof tab>) => addonsGroup(store.state().contributions)?.map((r) => r.name) ?? null;
  const listBody = recorded('list').body as Record<string, unknown>;
  // Anna's tab: the sample approved for her; her list kept in the browser.
  const anna = tab('anna', listBody);
  await anna.read();
  heard = [];
  assert.deepEqual(group(anna), ['Sample addon']);
  assert.ok(map.has(STORED_PREFIX + 'anna'));
  // Ben signs in in another tab of the browser; the server adds another addon for him.
  browser = 'ben';
  const ben = tab('ben', { ...listBody, contributions: [other({ key: 'asked', slot: 'page', template: 'list', title: 'asked for' })] });
  await ben.read();
  assert.deepEqual(group(ben), ['requests']);
  // Keeping his, his tab dropped every other account's copy (19.8: the list goes at once).
  assert.ok(!map.has(STORED_PREFIX + 'anna'));
  assert.deepEqual(heard.map(([k, v]) => [k, v === null]), [[STORED_PREFIX + 'anna', true], [STORED_PREFIX + 'ben', false]]);
  // Her tab hears it: her group goes, and his addons never show in it.
  const seen: (string[] | null)[] = [];
  const unsubscribe = anna.subscribe(() => seen.push(group(anna)));
  deliver(anna);
  assert.equal(group(anna), null);
  // Read again while the browser's sign-in is his: nothing is asked for her, and nothing shows.
  await anna.read();
  assert.equal(group(anna), null);
  unsubscribe();
  assert.ok(seen.length > 0);
  assert.ok(seen.every((names) => !names?.includes('requests')), JSON.stringify(seen));
  // She signs in again in another tab: her tab, read again, names hers, never his - and his tab drops his.
  browser = 'anna';
  await anna.read();
  assert.deepEqual(group(anna), ['Sample addon']);
  deliver(ben);
  assert.equal(group(ben), null);
  assert.deepEqual([...map.keys()], [STORED_PREFIX + 'anna']);
  // She leaves the browser: her tab names nothing more.
  anna.forget('anna');
  assert.equal(group(anna), null);
});
