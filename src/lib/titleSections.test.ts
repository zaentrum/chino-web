// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sectionTitleId, sectionValues, titleSectionsOf } from './titleSections.ts';
import { CONTENT_LIMITS, answerWithin, contentOf, contentPath, readContent, shownFor, type ContentFetch, type ContentRead } from './contributionContent.ts';
import { NO_CONTRIBUTIONS, SLOT_LIMITS, SLOT_TEMPLATES, contributionListOf, findContribution, type Contribution } from './contributions.ts';
import { readSimilar, similarPath, type SimilarFetch } from './similarItems.ts';

// An addon's sections on a title's page (docs/chino, addons in the apps,
// 19.5.2, 19.3.2, 19.12), against what portal-api answered with the sample
// addon installed (harness/recorded/, harness/record.mjs).

type Recorded = { request: { method: string; path: string }; status: number; body: unknown };

function recorded(name: string): Recorded {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}

const source = (...p: string[]) => readFileSync(new URL(`../${p.join('/')}`, import.meta.url), 'utf8');

const LIST = contributionListOf(recorded('list').body)!;
const ABOUT = findContribution(LIST.contributions, 'sample', 'about')!;
const MORE = findContribution(LIST.contributions, 'sample', 'more')!;
const ADDON = ABOUT.addonTitle;

function answering(name: string, asked: string[] = []): ContentFetch {
  const r = recorded(name);
  return async (path) => {
    asked.push(path);
    return { status: r.status, json: async () => r.body };
  };
}

function contribution(addon: string, key: string, slot: string, template: string, title: string) {
  return { addon, addonTitle: addon, key, slot, template, title, icon: '' };
}

const detail = () => source('components', 'DetailPage.tsx');
const at = (text: string, s: string) => {
  const i = text.indexOf(s);
  assert.ok(i >= 0, s);
  return i;
};

// ─── where they stand ────────────────────────────────────────────────────────

test('19.C10: the sections stand after "More like this", or last on the page where the title has none', () => {
  const page = detail();
  const episodes = at(page, '<EpisodesList ');
  const wrapper = at(page, '<div className="mt-10 empty:hidden">');
  const more = at(page, 'title="More like this"');
  const sections = at(page, '<TitleSections title={sectionsFor} />');
  assert.ok(episodes < wrapper && wrapper < more && more < sections);
  // "More like this" is drawn only where it holds a title; the sections come
  // after it either way, in the same place of the page.
  assert.match(page, /\{similar\.length > 0 \? \(\s*<MediaRow\s+title="More like this"/);
  // Nothing of the page stands after them: no element opens after them.
  const after = page.slice(sections + '<TitleSections title={sectionsFor} />'.length);
  assert.doesNotMatch(after, /<[A-Za-z]/);
  // Once on the page.
  assert.equal(page.split('<TitleSections ').length - 1, 1);
});

test('19.C10: nothing of an addon joins the row of actions, and nothing of it is in the player', () => {
  const page = detail();
  // The row of actions: from Play to the last toggle.
  const row = page.slice(at(page, '<div className={`flex flex-wrap ${ACTION_GAP} mb-6`}>'), at(page, '<LikedToggle '));
  assert.doesNotMatch(row, /TitleSections|AddonContent|addons\//);
  assert.ok(at(page, '<LikedToggle ') < at(page, '<TitleSections '));
  assert.doesNotMatch(source('components', 'PlayerPage.tsx'), /addons\/|TitleSections|AddonContent/);
});

// ─── what is handed over, and when ───────────────────────────────────────────

test('19.C10: a section is handed the title\'s catalog id; portal-api reads its kind and TMDB id from the catalog', async () => {
  // A movie's and a series' own id; an episode's page is its show's.
  assert.equal(sectionTitleId({ type: 'movie' }, 'demo-sintel'), 'demo-sintel');
  assert.equal(sectionTitleId({ type: 'series' }, 'demo-pioneer-one'), 'demo-pioneer-one');
  assert.equal(sectionTitleId({ type: 'episode', parent_id: 'demo-pioneer-one' }, 'demo-pioneer-one-e1'), 'demo-pioneer-one');
  assert.equal(sectionTitleId({ type: 'episode' }, 'an-episode'), null, 'an episode without its show asks nothing');
  assert.equal(sectionTitleId({ type: 'person' }, 'someone'), null);
  assert.equal(sectionTitleId({}, 'demo-sintel'), null);
  assert.equal(sectionTitleId({ type: 'movie' }, ''), null);

  // At portal-api's route for the section, as `title`, and nothing else: no
  // kind and no TMDB id of the web's.
  assert.deepEqual(sectionValues('demo-sintel'), { title: 'demo-sintel' });
  const asked: string[] = [];
  const sintel = await readContent(answering('about-sintel', asked), ABOUT, sectionValues('demo-sintel'), 'tok', '');
  assert.deepEqual(asked, ['/api/portal/contributions/chino/sample/about?title=demo-sintel']);
  assert.equal(recorded('about-sintel').request.path, asked[0]);
  assert.equal(contentPath(MORE, sectionValues('demo-pioneer-one')), recorded('more-series').request.path);

  // The kind and the TMDB id came from the catalog, as portal-api answered:
  // the sample's facts say a film for Sintel and a series of 6 episodes for
  // Pioneer One, asked for by the catalog id alone.
  const facts = (r: ContentRead) => (r.phase === 'answered' && r.content.template === 'facts' ? r.content.facts.map((f) => `${f.label} ${f.text}`) : []);
  assert.deepEqual(facts(sintel), ['year 2010', 'kind film']);
  const series = await readContent(answering('about-series'), ABOUT, sectionValues('demo-pioneer-one'), 'tok', '');
  assert.deepEqual(facts(series), ['year 2010', 'kind series', 'episodes 6']);
});

test('19.C10: a title without a TMDB id: the sample\'s sections take one, and none of them shows', async () => {
  // The catalog holds no TMDB id for Coffee Run: portal-api doesn't ask the
  // addon, and answers each section with nothing in it.
  for (const [name, c] of [['about-no-tmdb', ABOUT], ['more-no-tmdb', MORE]] as const) {
    const r = recorded(name);
    assert.equal(r.request.path, contentPath(c, sectionValues('demo-coffee-run')));
    assert.equal(r.status, 200);
    const read = await readContent(answering(name), c, sectionValues('demo-coffee-run'), 'tok', '');
    assert.equal(read.phase, 'answered');
    assert.deepEqual(shownFor('section', read, ADDON, true), { shows: 'nothing' }, name);
  }
  // A TMDB id the sample doesn't know: the same.
  const unknown = await readContent(answering('about-unknown'), ABOUT, sectionValues('demo-unknown'), 'tok', '');
  assert.deepEqual(shownFor('section', unknown, ADDON, true), { shows: 'nothing' });
});

test('19.C10: the sections are asked once the page\'s own parts show: the title, and "More like this" answered', () => {
  const page = detail();
  // Not while the page waits for its title.
  assert.ok(at(page, 'if (!data || redirectEpisodeId) {') < at(page, '<TitleSections '));
  // Once "More like this" is answered, which says where they stand; a later
  // read of that row keeps them.
  assert.match(page, /const \{ items: similar, loading: similarLoading \} = useSimilarItems\(itemId, 12\);/);
  assert.match(page, /useEffect\(\(\) => \{\s*if \(!similarLoading\) setPartsShownFor\(itemId\);\s*\}, \[similarLoading, itemId\]\);/);
  assert.match(page, /const sectionsFor = partsShownFor === itemId \? sectionTitleId\(data, itemId\) : null;/);
  // Each section is the title's own: another title is another section.
  assert.match(source('components', 'addons', 'TitleSections.tsx'), /key=\{`\$\{c\.addon\}\/\$\{c\.key\} \$\{title\}`\}/);
  // Nothing while a section loads: no blocks, so the page doesn't jump twice
  // (19.12); and no time limit of a group's.
  const loading: ContentRead = { phase: 'loading' };
  assert.deepEqual(shownFor('section', loading, ADDON, true), { shows: 'nothing' });
  assert.equal(answerWithin('section'), null);
});

// ─── how many, and the states ────────────────────────────────────────────────

test('19.C10: "More like this" stopped and asked again: only the read asked again settles the row, so the sections wait for it', async () => {
  /** A read a test answers by hand; stopping it rejects it, as the browser's fetch does. */
  function byHand() {
    const asked: string[] = [];
    let reply: ((a: { ok: boolean; json(): Promise<unknown> }) => void) | undefined;
    const fetcher: SimilarFetch = (path, init) => {
      asked.push(path);
      return new Promise((resolve, reject) => {
        reply = resolve;
        init.signal.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError')));
      });
    };
    return { fetcher, asked, answer: (items: unknown[]) => reply!({ ok: true, json: async () => ({ items, total: items.length }) }) };
  }
  assert.equal(similarPath('demo-sintel', 12), '/api/v1/items/demo-sintel/similar?limit=12');

  // The page asks; a new stream token comes while it waits, so the page stops
  // that read and asks again.
  const first = new AbortController();
  const one = byHand();
  const firstRead = readSimilar(one.fetcher, 'demo-sintel', 12, 'tok', first.signal);
  first.abort();
  const second = new AbortController();
  const two = byHand();
  const secondRead = readSimilar(two.fetcher, 'demo-sintel', 12, 'tok2', second.signal);
  // The stopped read settles nothing: not an empty row, not "answered".
  assert.equal(await firstRead, null);
  // The read asked again settles the row, with what it holds.
  two.answer([{ id: 'demo-spring' }, { id: 'demo-elephants-dream' }]);
  assert.deepEqual(await secondRead, [{ id: 'demo-spring' }, { id: 'demo-elephants-dream' }]);
  assert.deepEqual(two.asked, ['/api/v1/items/demo-sintel/similar?limit=12']);

  // An answer that comes in after its read was stopped settles nothing either.
  const late = new AbortController();
  const three = byHand();
  const lateRead = readSimilar(
    (path, init) => three.fetcher(path, { ...init, signal: new AbortController().signal }),
    'demo-sintel',
    12,
    'tok',
    late.signal,
  );
  late.abort();
  three.answer([{ id: 'demo-spring' }]);
  assert.equal(await lateRead, null);

  // A read that failed, or an answer without titles, is a row with nothing
  // in it: answered, and the sections go last on the page.
  const failing: SimilarFetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  assert.deepEqual(await readSimilar(failing, 'demo-sintel', 12, 'tok', new AbortController().signal), []);
  const refused: SimilarFetch = async () => ({ ok: false, json: async () => ({}) });
  assert.deepEqual(await readSimilar(refused, 'demo-sintel', 12, 'tok', new AbortController().signal), []);
  const none: SimilarFetch = async () => ({ ok: true, json: async () => ({ total: 0 }) });
  assert.deepEqual(await readSimilar(none, 'demo-sintel', 12, 'tok', new AbortController().signal), []);

  // The row's loading ends with an answer, never with a stopped read; the
  // sections are asked when it ends.
  const hook = source('hooks', 'useSimilarItems.ts');
  assert.match(hook, /if \(found === null\) return;/);
  assert.doesNotMatch(hook, /\.finally\(/);
});

test('19.C10: the sections are asked again only for another title or another list: a read of the title again keeps the page, and them', () => {
  const page = detail();
  // The spinner only until the title is there: the catalog changing, or a
  // new stream token, reads the title again under the page as it is.
  assert.match(page, /if \(!data \|\| redirectEpisodeId\) \{/);
  assert.doesNotMatch(page, /if \(loading \|\|/);
  // The same title asks the same address, so a section keeps what it shows;
  // another title is another address, and another section.
  assert.equal(contentPath(ABOUT, sectionValues('demo-sintel')), contentPath(ABOUT, sectionValues('demo-sintel')));
  assert.notEqual(contentPath(ABOUT, sectionValues('demo-sintel')), contentPath(ABOUT, sectionValues('demo-spring')));
  assert.match(source('components', 'addons', 'TitleSections.tsx'), /key=\{`\$\{c\.addon\}\/\$\{c\.key\} \$\{title\}`\}/);
  // A list read again that names the same sections asks nothing again; one
  // that adds a section asks that one.
  const again = contributionListOf(structuredClone(recorded('list').body))!;
  assert.deepEqual(
    titleSectionsOf(again.contributions).map((c) => contentPath(c, sectionValues('demo-sintel'))),
    titleSectionsOf(LIST.contributions).map((c) => contentPath(c, sectionValues('demo-sintel'))),
  );
});

test('19.C10: a section for each contribution to title.section, three at the most, as facts or as a row of cards', () => {
  assert.deepEqual(titleSectionsOf(LIST.contributions).map((c) => `${c.key} ${c.template}`), ['about facts', 'more cards']);
  assert.deepEqual(titleSectionsOf(NO_CONTRIBUTIONS.contributions), []);
  assert.equal(SLOT_LIMITS['title.section'], 3);
  assert.deepEqual(SLOT_TEMPLATES['title.section'], ['facts', 'cards']);
  const four = [
    contribution('one', 'a', 'title.section', 'facts', 'first'),
    contribution('one', 'g', 'search.group', 'cards', 'a group'),
    contribution('two', 'b', 'title.section', 'cards', 'second'),
    contribution('two', 'c', 'title.section', 'facts', 'third'),
    contribution('three', 'd', 'title.section', 'cards', 'fourth'),
  ] as Contribution[];
  assert.deepEqual(titleSectionsOf(four).map((c) => c.title), ['first', 'second', 'third']);
  // The list read from portal-api keeps three as well, and no section of another template.
  const list = contributionListOf({ schema: 1, contributions: [...four, contribution('four', 'e', 'title.section', 'list', 'a list')] })!;
  assert.deepEqual(titleSectionsOf(list.contributions).map((c) => c.title), ['first', 'second', 'third']);
  // A row of up to 20 cards; up to 6 facts.
  assert.equal(CONTENT_LIMITS.cards, 20);
  assert.equal(CONTENT_LIMITS.facts, 6);
  const more = contentOf(recorded('more-sintel').body, MORE)!;
  assert.equal(more.template, 'cards');
  assert.equal(shownFor('section', { phase: 'answered', content: more }, ADDON, false).shows, 'content');
});

test('19.C10: a section with nothing in it, one that failed, one gone and one out of reach are left out with their heading', async () => {
  // Nothing in it.
  const empty = structuredClone(recorded('about-sintel').body) as { facts: unknown[] };
  empty.facts = [];
  assert.deepEqual(shownFor('section', { phase: 'answered', content: contentOf(empty, ABOUT)! }, ADDON, true), { shows: 'nothing' });
  // A title the catalog doesn't hold: 404.
  const gone = await readContent(answering('about-no-title'), ABOUT, sectionValues('demo-nothing'), 'tok', '');
  assert.deepEqual(gone, { phase: 'failed', status: 404 });
  assert.deepEqual(shownFor('section', gone, ADDON, true), { shows: 'nothing' });
  // The addon or the catalog failed: 502.
  assert.deepEqual(shownFor('section', { phase: 'failed', status: 502 }, ADDON, true), { shows: 'nothing' });
  // Nothing answered.
  const unreachable: ContentFetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  assert.deepEqual(shownFor('section', await readContent(unreachable, ABOUT, sectionValues('demo-sintel'), 'tok', ''), ADDON, true), { shows: 'nothing' });
  // A section that is gone doesn't send the page back, as a page of the addon's would.
  assert.doesNotMatch(source('components', 'addons', 'TitleSections.tsx'), /onGone/);
});

// ─── keyboard and screen reader ──────────────────────────────────────────────

test('19.C10: keyboard and screen reader: a section is headed as "More like this" is, its facts take no focus, its cards are named', () => {
  const sections = source('components', 'addons', 'TitleSections.tsx');
  // A heading one level under the title's, as "More like this" has.
  assert.match(sections, /place="section" values=\{values\} level=\{2\}/);
  assert.match(source('components', 'MediaRow.tsx'), /<h2 className=\{ROW_HEADING\}>\{title\}<\/h2>/);
  assert.match(detail(), /<h1 className="text-3xl md:text-4xl font-bold mb-2">\{data\.title\}<\/h1>/);
  // Where a card leads is the pages' (19.C11): here it opens nothing, so it is no stop of Tab.
  assert.doesNotMatch(sections, /onOpen|onAction/);
  const templates = source('components', 'addons', 'AddonTemplates.tsx');
  // Facts: a list of terms, under a section named by its heading, nothing focusable.
  const facts = templates.slice(at(templates, 'export function FactsTemplate'), at(templates, 'function TitledRow'));
  assert.match(facts, /<section aria-labelledby=\{id\} className="mb-8">/);
  assert.match(facts, /<dl /);
  assert.match(facts, /<dt /);
  assert.match(facts, /<dd /);
  assert.doesNotMatch(facts, /<button|<a |tabIndex/);
  // A card is named by its title and described by its line; the row is named as its section.
  const parts = source('components', 'addons', 'AddonParts.tsx');
  assert.match(parts, /<div className=\{look\} aria-label=\{card\.title\} aria-describedby=\{described\} role="group">/);
  assert.match(templates, /label=\{`\$\{named\.addonTitle\} · \$\{named\.title\}`\}/);
  // As a row of the page: the row's own width, not search's.
  assert.doesNotMatch(sections, /cardWidth/);
});

test('19.C10: every text of the sections follows the browser\'s text size: no size in pixels', () => {
  for (const file of [
    source('components', 'addons', 'TitleSections.tsx'),
    source('components', 'DetailPage.tsx'),
    source('components', 'addons', 'AddonTemplates.tsx'),
  ]) {
    assert.doesNotMatch(file, /\btext-\[[0-9.]+px\]/);
    assert.doesNotMatch(file, /\b(leading|tracking)-\[[0-9.]+px\]/);
    assert.doesNotMatch(file, /fontSize/);
  }
});
