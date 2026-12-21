// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GROUP_AFTER_KEY_MS,
  GROUP_FROM_CHARACTERS,
  SEARCH_POSTER_MIN_PX,
  SEARCH_WORDS_LIMIT,
  counted,
  forgotten,
  groupKey,
  groupSaid,
  groupWords,
  groupsSaid,
  libraryDoneFor,
  oldButtonsShow,
  saidFor,
  searchGroupsOf,
  searchPosterWidth,
  wordsPause,
  type GroupCounts,
} from './searchGroups.ts';
import {
  CONTENT_LIMITS,
  GROUP_WITHIN_MS,
  NOT_ANSWERED_IN_TIME,
  answerWithin,
  askContent,
  cardsShown,
  contentOf,
  contentPath,
  readContent,
  shownFor,
  type ContentFetch,
  type ContentRead,
  type Timers,
} from './contributionContent.ts';
import { NO_CONTRIBUTIONS, contributionListOf, findContribution, type Contribution } from './contributions.ts';

// An addon's group in search (docs/chino, addons in the apps, 19.5.1, 19.12
// and 19.13), against what portal-api answered with the sample addon
// installed (harness/recorded/, harness/record.mjs).

type Recorded = { request: { method: string; path: string }; status: number; body: unknown };

function recorded(name: string): Recorded {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}

const source = (...p: string[]) => readFileSync(new URL(`../${p.join('/')}`, import.meta.url), 'utf8');

const LIST = contributionListOf(recorded('list').body)!;
const FIND = findContribution(LIST.contributions, 'sample', 'find')!;
const ABOUT = findContribution(LIST.contributions, 'sample', 'about')!;
const ADDON = FIND.addonTitle;
const EL_CARDS = (recorded('find-el').body as { items: unknown[] }).items.length;

function answering(name: string, asked: string[] = []): ContentFetch {
  const r = recorded(name);
  return async (path) => {
    asked.push(path);
    return { status: r.status, json: async () => r.body };
  };
}

/** A fetch a test answers by hand, with a recorded answer, when it wants:
 *  what it was asked, and the signal it was asked with. */
function byHand() {
  const asked: string[] = [];
  let signal: AbortSignal | undefined;
  let reply: ((a: { status: number; json(): Promise<unknown> }) => void) | undefined;
  const fetcher: ContentFetch = (path, init) => {
    asked.push(path);
    signal = init.signal;
    return new Promise((resolve) => {
      reply = resolve;
    });
  };
  return {
    fetcher,
    asked,
    get aborted() {
      return signal?.aborted ?? false;
    },
    answer(name: string) {
      const r = recorded(name);
      reply!({ status: r.status, json: async () => r.body });
    },
  };
}

/** Lets what an answer sets going run. */
const settled = () => new Promise((r) => setImmediate(r));

/** Timers a test moves by hand. */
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

function contribution(addon: string, key: string, slot: string, title: string) {
  return { addon, addonTitle: addon, key, slot, template: slot === 'search.group' ? 'cards' : 'facts', title, icon: '' };
}

// ─── when and with what it is asked ──────────────────────────────────────────

test('19.C9: the group is asked with the words of the library\'s search, from the second character on, 200 at the most', () => {
  assert.equal(GROUP_FROM_CHARACTERS, 2);
  assert.equal(SEARCH_WORDS_LIMIT, 200);
  assert.equal(groupWords(''), null);
  assert.equal(groupWords('e'), null);
  assert.equal(groupWords('  e  '), null, 'the spaces around the words are no characters of them');
  assert.equal(groupWords('ee'), 'ee');
  assert.equal(groupWords(' Sintel '), 'Sintel');
  assert.equal(groupWords('tears of'), 'tears of', 'the words as typed');
  // Characters, not UTF-16 units: one sign is one character.
  assert.equal(groupWords('\u{1F3AC}'), null);
  assert.equal(groupWords('\u{1F3AC}\u{1F3AC}'), '\u{1F3AC}\u{1F3AC}');
  const long = 'é'.repeat(150) + '\u{1F3AC}'.repeat(100);
  assert.equal(Array.from(groupWords(long)!).length, 200);
  assert.equal(groupWords(long), 'é'.repeat(150) + '\u{1F3AC}'.repeat(50));
  // At portal-api's route for the group, as `words`, and nothing else.
  assert.equal(contentPath(FIND, { words: groupWords(' el ')! }), '/api/portal/contributions/chino/sample/find?words=el');
  assert.equal(recorded('find-el').request.path, '/api/portal/contributions/chino/sample/find?words=el');
});

test('19.C9: a quarter of a second after the last key; new words drop the group of the words before at once', () => {
  assert.equal(GROUP_AFTER_KEY_MS, 250);
  const t = clock();
  const handed: (string | null)[] = [];
  const pause = wordsPause((w) => handed.push(w), t.timers);

  pause.typed('e');
  t.tick(1000);
  assert.deepEqual(handed, [], 'one character asks nothing');

  pause.typed('el');
  t.tick(249);
  assert.deepEqual(handed, []);
  t.tick(1);
  assert.deepEqual(handed, ['el'], '250 ms after the last key');

  // Typing on: the group of "el" goes at once, and the words are handed over
  // 250 ms after the last key only.
  pause.typed('ele');
  assert.deepEqual(handed, ['el', null]);
  t.tick(200);
  pause.typed('elep');
  t.tick(200);
  pause.typed('eleph');
  t.tick(249);
  assert.deepEqual(handed, ['el', null]);
  t.tick(1);
  assert.deepEqual(handed, ['el', null, 'eleph']);

  // The same words again keep what shows.
  pause.typed('eleph ');
  t.tick(1000);
  assert.deepEqual(handed, ['el', null, 'eleph']);

  // Back to one character: the group goes, nothing is asked.
  pause.typed('e');
  t.tick(1000);
  assert.deepEqual(handed, ['el', null, 'eleph', null]);

  // Leaving the page stops what waits.
  pause.typed('si');
  pause.stop();
  t.tick(1000);
  assert.deepEqual(handed, ['el', null, 'eleph', null]);
  assert.equal(t.pending, 0);
});

test('19.C9: an answer for words no longer asked is dropped: its read stops, and it shows nowhere', async () => {
  const t = clock();
  const el = byHand();
  const reads: ContentRead[] = [];
  const stop = askContent(el.fetcher, FIND, { words: 'el' }, 'group', 'tok', '', t.timers, (r) => reads.push(r));
  assert.deepEqual(el.asked, ['/api/portal/contributions/chino/sample/find?words=el']);
  // The words change before "el" is answered: the place stops its read.
  t.tick(200);
  stop();
  assert.equal(el.aborted, true);
  assert.equal(t.pending, 0, 'nothing counts the 3 seconds of a read that stopped');
  // Its answer, late, and the time after it settle nothing.
  el.answer('find-el');
  await settled();
  t.tick(5000);
  assert.deepEqual(reads, []);

  // The new words are a read of their own, which shows.
  const ele = byHand();
  askContent(ele.fetcher, FIND, { words: 'ele' }, 'group', 'tok', '', t.timers, (r) => reads.push(r));
  assert.deepEqual(ele.asked, ['/api/portal/contributions/chino/sample/find?words=ele']);
  ele.answer('find-el');
  await settled();
  assert.deepEqual(
    reads.map((r) => r.phase),
    ['answered'],
  );
});

test('19.C9: a group answered in time stays; one not answered within 3 seconds is left out, its read stopped, and an answer after that ignored', async () => {
  assert.equal(GROUP_WITHIN_MS, 3000);
  assert.equal(answerWithin('group'), 3000);
  {
    // Answered at 0.4 s: it shows, and still at 3 seconds and long after.
    const t = clock();
    const f = byHand();
    const reads: ContentRead[] = [];
    askContent(f.fetcher, FIND, { words: 'el' }, 'group', 'tok', '', t.timers, (r) => reads.push(r));
    t.tick(400);
    f.answer('find-el');
    await settled();
    assert.equal(t.pending, 0, 'an answer stops the 3 seconds');
    t.tick(2600);
    t.tick(10_000);
    assert.deepEqual(
      reads.map((r) => r.phase),
      ['answered'],
    );
    assert.equal(f.aborted, false);
    assert.equal(cardsShown(shownFor('group', reads[0], ADDON, true)), EL_CARDS);
  }
  {
    // Nothing by 3 seconds: not answered in time, left out, its read stopped;
    // the answer at 3.1 seconds shows nothing.
    const t = clock();
    const f = byHand();
    const reads: ContentRead[] = [];
    askContent(f.fetcher, FIND, { words: 'el' }, 'group', 'tok', '', t.timers, (r) => reads.push(r));
    t.tick(2999);
    assert.deepEqual(reads, []);
    assert.equal(f.aborted, false);
    t.tick(1);
    assert.deepEqual(reads, [NOT_ANSWERED_IN_TIME]);
    assert.equal(f.aborted, true);
    assert.deepEqual(shownFor('group', reads[0], ADDON, true), { shows: 'nothing' });
    t.tick(100);
    f.answer('find-el');
    await settled();
    assert.deepEqual(reads, [NOT_ANSWERED_IN_TIME]);
  }
  {
    // A section waits as long as portal-api lets a read take: no 3 seconds.
    assert.equal(answerWithin('section'), null);
    assert.equal(answerWithin('page'), null);
    const t = clock();
    const f = byHand();
    const reads: ContentRead[] = [];
    askContent(f.fetcher, ABOUT, { title: 'demo-sintel' }, 'section', 'tok', '', t.timers, (r) => reads.push(r));
    assert.equal(t.pending, 0);
    t.tick(60_000);
    f.answer('about-sintel');
    await settled();
    assert.deepEqual(
      reads.map((r) => r.phase),
      ['answered'],
    );
  }
});

test('19.C9: the library\'s search is never held back: the group is asked beside it and shows when it is answered', () => {
  const page = source('components', 'SearchPage.tsx');
  // The library's search is asked as before, with the page's words.
  assert.match(page, /const search = useSearch\(query, \{ limit: 60, people: 12, perType: 30 \}\);/);
  // The groups wait for no state of the library's: they stand there whatever it came to.
  assert.match(page, /\n {10}<SearchGroups words=\{groupWords\} libraryDone=\{!loading\} cardWidth=\{posterWidth\} \/>/);
  assert.match(page, /const groupWords = useGroupWords\(query\);/);
  // Nothing while a group loads: no blocks, so the page doesn't jump twice (19.12).
  const loading: ContentRead = { phase: 'loading' };
  assert.deepEqual(shownFor('group', loading, ADDON, false), { shows: 'nothing' });
  assert.deepEqual(shownFor('group', loading, ADDON, true), { shows: 'nothing' });
});

// ─── where it stands, and how many ───────────────────────────────────────────

// Where the groups stand on the page, and when an addon's buttons show there:
// components/SearchPage.test.tsx.

test('19.C9: a group for each contribution to search.group, two at the most, in the order of the list', () => {
  assert.deepEqual(searchGroupsOf(LIST.contributions).map((c) => c.key), ['find']);
  assert.deepEqual(searchGroupsOf(NO_CONTRIBUTIONS.contributions), []);
  const three = [
    contribution('one', 'a', 'search.group', 'first'),
    contribution('one', 'b', 'title.section', 'a section'),
    contribution('two', 'c', 'search.group', 'second'),
    contribution('three', 'd', 'search.group', 'third'),
  ] as Contribution[];
  assert.deepEqual(searchGroupsOf(three).map((c) => c.title), ['first', 'second']);
  // The list read from portal-api keeps two as well.
  const list = contributionListOf({ schema: 1, contributions: three })!;
  assert.deepEqual(searchGroupsOf(list.contributions).map((c) => c.title), ['first', 'second']);
});

test('19.C9: one line of up to 20 cards; empty, failed, unreachable and not answered within 3 seconds are left out with their heading', async () => {
  const el = contentOf(recorded('find-el').body, FIND)!;
  assert.equal(el.template, 'cards');
  const shown = shownFor('group', { phase: 'answered', content: el }, ADDON, false);
  assert.equal(shown.shows, 'content');
  assert.equal(cardsShown(shown), (recorded('find-el').body as { items: unknown[] }).items.length);
  // Of more than 20, the first 20.
  const many = structuredClone(recorded('find-el').body) as { items: unknown[] };
  many.items = Array.from({ length: 25 }, (_, i) => ({ ...(many.items[0] as object), title: `open title ${i + 1}` }));
  const twenty = contentOf(many, FIND)!;
  assert.equal(CONTENT_LIMITS.cards, 20);
  assert.equal(twenty.template === 'cards' && twenty.items.length, 20);
  assert.equal(twenty.template === 'cards' && twenty.items[19].title, 'open title 20');

  // Nothing found: left out.
  const none = await readContent(answering('find-none'), FIND, { words: 'zz' }, 'tok', '');
  assert.deepEqual(shownFor('group', none, ADDON, true), { shows: 'nothing' });
  assert.equal(cardsShown(shownFor('group', none, ADDON, true)), 0);
  // The addon failed (502), or nothing answered: left out without a word.
  assert.deepEqual(shownFor('group', { phase: 'failed', status: 502 }, ADDON, true), { shows: 'nothing' });
  const unreachable: ContentFetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  assert.deepEqual(shownFor('group', await readContent(unreachable, FIND, { words: 'el' }, 'tok', ''), ADDON, true), { shows: 'nothing' });
  // Not answered within 3 seconds (askContent, above): left out.
  assert.deepEqual(shownFor('group', NOT_ANSWERED_IN_TIME, ADDON, true), { shows: 'nothing' });
});

test('19.C9: a screen reader hears each group after the library\'s count: its heading and how many it holds', () => {
  // 19.13's words.
  const requests = { addonTitle: 'requests', title: 'not in the library' };
  assert.equal(groupSaid(requests, 1), 'requests · not in the library, 1 result');
  assert.equal(groupSaid(requests, 3), 'requests · not in the library, 3 results');
  // After the library's count: nothing while its search is under way.
  assert.equal(groupsSaid([{ c: requests, count: 3 }], false), '');
  assert.equal(groupsSaid([{ c: requests, count: 3 }], true), 'requests · not in the library, 3 results');
  // Those that show, in the order they stand; one left out says nothing.
  const other = { addonTitle: 'other', title: 'elsewhere' };
  assert.equal(groupsSaid([{ c: requests, count: 0 }, { c: other, count: 2 }], true), 'other · elsewhere, 2 results');
  assert.equal(
    groupsSaid([{ c: requests, count: 1 }, { c: other, count: 2 }], true),
    'requests · not in the library, 1 result. other · elsewhere, 2 results',
  );
  // The sample's group for "el", as portal-api answered it.
  const el = shownFor('group', { phase: 'answered', content: contentOf(recorded('find-el').body, FIND)! }, ADDON, false);
  assert.equal(groupsSaid([{ c: FIND, count: cardsShown(el) }], true), `Sample addon · open titles, ${cardsShown(el)} results`);

  // A live region of its own, after the groups; the group named by its heading.
  const groups = source('components', 'addons', 'SearchGroups.tsx');
  assert.match(groups, /<p role="status" className="sr-only">\s*\{said\}\s*<\/p>/);
  const templates = source('components', 'addons', 'AddonTemplates.tsx');
  assert.match(templates, /<section aria-labelledby=\{id\} className="mb-8">\s*<AddonHeading id=\{id\} addonTitle=\{named\.addonTitle\} title=\{named\.title\} level=\{level\} \/>/);
});

test('19.C9: a screen reader hears the groups once for their words: never a count given for other words, and not again when the library searches again', () => {
  const el = groupKey(FIND, 'el');
  assert.notEqual(el, groupKey(FIND, 'ele'), 'other words are another group');
  let counts: GroupCounts = {};
  counts = counted(counts, el, 3);
  assert.equal(counted(counts, el, 3), counts, 'the same count keeps the counts as they are');
  assert.equal(saidFor([FIND], 'el', counts, true), 'Sample addon · open titles, 3 results');
  // New words: the count "el" gave is not said for "ele", which has none yet.
  assert.equal(saidFor([FIND], 'ele', counts, true), '');
  assert.equal(saidFor([FIND], null, counts, true), '');
  // A group that goes takes its count with it: back for the same words, it
  // says nothing until it is answered again.
  counts = forgotten(counts, el);
  assert.deepEqual(counts, {});
  assert.equal(forgotten(counts, el), counts);
  assert.equal(saidFor([FIND], 'el', counts, true), '');

  // The library's search done for the words, kept while it searches again
  // for the same words (the catalog changed, or "try again").
  let done = libraryDoneFor(null, 'el', false);
  assert.equal(done, null, 'while the library searches, nothing yet');
  done = libraryDoneFor(done, 'el', true);
  assert.equal(done, 'el');
  done = libraryDoneFor(done, 'el', false);
  assert.equal(done, 'el', 'searching again for the same words keeps what is said');
  done = libraryDoneFor(done, 'ele', false);
  assert.equal(done, null, 'new words: nothing until the library is done for them');
  done = libraryDoneFor(done, 'ele', true);
  assert.equal(done, 'ele');
  assert.equal(libraryDoneFor('ele', null, true), null);
  // So the status keeps its words through a search again: nothing is said twice.
  const three = counted({}, el, 3);
  const before = saidFor([FIND], 'el', three, libraryDoneFor(null, 'el', true) === 'el');
  const during = saidFor([FIND], 'el', three, libraryDoneFor('el', 'el', false) === 'el');
  assert.equal(during, before);
  assert.notEqual(before, '');

  // The groups' status follows them; a group that goes forgets its count.
  const groups = source('components', 'addons', 'SearchGroups.tsx');
  assert.match(groups, /const said = saidFor\(shown, words, counts, nowDoneFor !== null && nowDoneFor === words\);/);
  assert.match(groups, /useEffect\(\(\) => \(\) => count\(key, null\), \[count, key\]\);/);
});

test('19.C9: keyboard and screen reader: the group follows the library in the order of focus, under the page\'s heading, its cards named by their titles', () => {
  const groups = source('components', 'addons', 'SearchGroups.tsx');
  // A group's heading is one level under the page's, as cast & crew's is.
  assert.match(groups, /place="group" values=\{values\} level=\{2\}/);
  assert.match(source('components', 'SearchPage.tsx'), /<h1 className=/);
  // Where a card leads is the pages' (19.C11): here a card opens nothing, so
  // it is no stop of Tab. Where the line runs past the page's edge - on a
  // phone - its arrow is a stop, and the line itself, which the browser
  // lets the keys scroll, named as its group.
  assert.doesNotMatch(groups, /onOpen/);
  const parts = source('components', 'addons', 'AddonParts.tsx');
  assert.match(parts, /<div className=\{look\} aria-label=\{card\.title\} aria-describedby=\{described\} role="group">/);
  assert.match(parts, /aria-label="Scroll right"/);
  // The line is named as its group: "Sample addon · open titles".
  assert.match(source('components', 'addons', 'AddonTemplates.tsx'), /label=\{`\$\{named\.addonTitle\} · \$\{named\.title\}`\}/);
});

// ─── how it looks ────────────────────────────────────────────────────────────

test('19.C9: a group\'s cards are as wide as the library\'s posters on the search page, at any text size', () => {
  // The page's grid, which the width follows.
  const page = source('components', 'SearchPage.tsx');
  assert.match(page, /grid grid-cols-2 sm:grid-cols-\[repeat\(auto-fill,minmax\(190px,1fr\)\)\] gap-4/);
  assert.equal(SEARCH_POSTER_MIN_PX, 190);
  // A phone: two to a line, 1rem apart.
  assert.equal(searchPosterWidth(358, 16, false), 171);
  // A computer, 1440 wide: six of 208.
  assert.equal(searchPosterWidth(1328, 16, true), 208);
  // The browser's text at 24 px: the gap grows with it.
  assert.equal(searchPosterWidth(358, 24, false), 167);
  assert.equal(Math.round(searchPosterWidth(1328, 24, true) * 100) / 100, 201.33);
  // Narrower than one poster: one, as wide as the page.
  assert.equal(searchPosterWidth(150, 16, true), 150);
  assert.equal(searchPosterWidth(0, 16, true), 0);
  // The group's line takes it; elsewhere a row's width stays.
  assert.match(source('components', 'addons', 'AddonParts.tsx'), /<li key=\{i\} className=\{ROW_CARD_WIDTH\} style=\{cardWidth \? \{ width: `\$\{cardWidth\}px` \} : undefined\}>/);
});

test('19.C9: every text of the group follows the browser\'s text size: no size in pixels', () => {
  for (const file of [source('components', 'addons', 'SearchGroups.tsx'), source('components', 'SearchPage.tsx')]) {
    assert.doesNotMatch(file, /\btext-\[[0-9.]+px\]/);
    assert.doesNotMatch(file, /\b(leading|tracking)-\[[0-9.]+px\]/);
    assert.doesNotMatch(file, /fontSize/);
  }
});

// ─── the old buttons (19.C22) ────────────────────────────────────────────────

test("19.C22: where an addon adds a group to search, a search that found nothing shows no buttons of search.empty", () => {
  // The sample adds a group to search: its button of search.empty goes,
  // whether its group shows for the words or not.
  assert.equal(oldButtonsShow(LIST.contributions, 'answered'), false);
  // Kept from before while the list is asked again: still a group, still none.
  assert.equal(oldButtonsShow(LIST.contributions, 'waiting'), false);
  assert.equal(oldButtonsShow(LIST.contributions, 'unreachable'), false);
  // A group past the two search shows is a group too.
  const third = [
    contribution('one', 'a', 'search.group', 'first'),
    contribution('two', 'b', 'search.group', 'second'),
  ] as Contribution[];
  assert.equal(oldButtonsShow(third, 'answered'), false);
});

test('19.C22: on a server where no addon adds a group to search, the buttons stay as before', () => {
  // Every contribution of the sample switched off: the list names none.
  const none = contributionListOf(recorded('list-none').body)!;
  assert.equal(oldButtonsShow(none.contributions, 'answered'), true);
  assert.equal(oldButtonsShow(NO_CONTRIBUTIONS.contributions, 'answered'), true);
  // Other slots don't count.
  assert.equal(oldButtonsShow([contribution('one', 'a', 'title.section', 'a section')] as Contribution[], 'answered'), true);
  // A server that offers no list, or a list that can't be read: as before.
  assert.equal(oldButtonsShow([], 'off'), true);
  assert.equal(oldButtonsShow([], 'unreachable'), true);
  // The list still asked for, none kept: they wait, so they don't show and then go.
  assert.equal(oldButtonsShow([], 'waiting'), false);
});
