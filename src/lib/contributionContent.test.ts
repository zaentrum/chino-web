// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  BLOCKS_AFTER_MS,
  CONTENT_LIMITS,
  COULDNT_LOAD_PAGE,
  CUT,
  NOTHING_HERE_YET,
  agoText,
  contentHeaders,
  contentOf,
  contentPath,
  dayText,
  didntAnswer,
  failedReason,
  isEmpty,
  pictureOf,
  plainText,
  readContent,
  shownFor,
  type Content,
  type ContentFetch,
  type ContentRead,
  type Place,
} from './contributionContent.ts';
import { contributionListOf, findContribution, type Contribution } from './contributions.ts';
import { MENUS, menuMove, openMenus } from './actionMenu.ts';

// The templates (docs/chino, addons in the apps, 19.6 and 19.12), against
// what portal-api answered with the sample addon installed
// (harness/recorded/, harness/record.mjs).

type Recorded = { request: { method: string; path: string }; status: number; headers: Record<string, string>; body: unknown };

function recorded(name: string): Recorded {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}

/** A recorded body, to change for a test. */
function bodyOf(name: string): Record<string, any> {
  return structuredClone(recorded(name).body) as Record<string, any>;
}

const LIST = contributionListOf(recorded('list').body)!;
function contribution(key: string): Contribution {
  const c = findContribution(LIST.contributions, 'sample', key);
  assert.ok(c, key);
  return c;
}
const FIND = contribution('find');
const ABOUT = contribution('about');
const MORE = contribution('more');
const DISCOVER = contribution('discover');
const KEPT = contribution('kept');
const TITLE = contribution('title');
const ADDON = FIND.addonTitle;

function content(c: Contribution, name: string): Content {
  const got = contentOf(recorded(name).body, c);
  assert.ok(got, name);
  return got;
}

const answered = (c: Content): ContentRead => ({ phase: 'answered', content: c });
const LOADING: ContentRead = { phase: 'loading' };

/** What each place shows while loading, before and after 0.4 seconds. */
function loading(place: Place) {
  return [shownFor(place, LOADING, ADDON, false), shownFor(place, LOADING, ADDON, true)];
}

const A_SEAL = '/api/portal/contributions/chino/sample/pictures/s1.abc_DEF-123';
const LONG = 'A text far longer than any field of a template holds: '.repeat(20);

// ─── the answers as they came ────────────────────────────────────────────────

test('19.C8: every recorded answer of the sample is one the web reads whole', () => {
  assert.equal(LIST.contributions.length, 6);
  const cards = content(FIND, 'find-el');
  assert.equal(cards.template, 'cards');
  if (cards.template !== 'cards') return;
  assert.deepEqual(
    cards.items.map((c) => [c.title, c.line, c.badge]),
    [
      ['Elephants Dream', '2006', null],
      ['Sintel', '2010', null],
      ['Tears of Steel', '2012', null],
    ],
  );
  // Every picture is a sealed address of portal-api's, and is kept.
  for (const c of cards.items) assert.match(c.picture, /^\/api\/portal\/contributions\/chino\/sample\/pictures\/s1\./);
  assert.deepEqual(cards.items[0].open, { key: 'title', with: { id: '2', kind: 'movie' } });

  const kept = content(FIND, 'find-sintel-kept');
  assert.ok(kept.template === 'cards');
  if (kept.template === 'cards') {
    assert.deepEqual(kept.items[0].badge, { text: 'kept', tone: 'green' });
    // A title the library holds opens the app's own page for it.
    assert.deepEqual(kept.items[0].open, { item: 'demo-sintel' });
  }

  const facts = content(ABOUT, 'about-sintel-kept');
  assert.deepEqual(facts, {
    template: 'facts',
    facts: [
      { label: 'year', text: '2010', time: '' },
      { label: 'kind', text: 'film', time: '' },
      { label: 'kept', text: '', time: bodyOf('about-sintel-kept').facts[2].time },
    ],
  });

  const rows = content(DISCOVER, 'discover');
  assert.ok(rows.template === 'rows');
  if (rows.template === 'rows') {
    assert.deepEqual(rows.rows.map((r) => [r.title, r.items.length]), [['short films', 7], ['a series', 1]]);
    assert.deepEqual(rows.rows[1].items[0].badge, { text: '6 episodes', tone: 'neutral' });
    assert.equal(rows.empty, 'Nothing to discover yet.');
  }

  const list = content(KEPT, 'kept');
  assert.ok(list.template === 'list');
  if (list.template === 'list') {
    assert.deepEqual(list.items.map((i) => i.title), ['Pioneer One', 'Tears of Steel', 'Sintel']);
    const row = list.items[1];
    assert.equal(row.line, '2012');
    assert.equal(row.note, 'In a future Amsterdam, a group of scientists tries to save the world from an ar…');
    assert.deepEqual(row.status, { text: 'kept', state: 'success' });
    assert.match(row.time, /^\d{4}-\d{2}-\d{2}T/);
    // An action's values go back as they were given: a whole number as one.
    assert.deepEqual(row.actions, [
      { key: 'let-go', label: 'let go', with: { id: 4 }, danger: true, confirm: 'Let go of Tears of Steel? It leaves the titles you kept.' },
    ]);
  }

  const detail = content(TITLE, 'title-sintel');
  assert.ok(detail.template === 'detail');
  if (detail.template === 'detail') {
    const d = detail.detail;
    assert.equal(d.title, 'Sintel');
    assert.deepEqual(d.facts.map((f) => f.text), ['2010', 'film']);
    assert.equal(d.text, 'A young woman searches the land for the baby dragon she once cared for.');
    assert.equal(d.status, null);
    assert.deepEqual(d.actions, [{ key: 'keep', label: 'keep', with: { id: 3 }, danger: false, confirm: '' }]);
    assert.deepEqual(d.sections.map((s) => [s.title, s.items.length]), [['more open titles', 7]]);
  }
  const keptDetail = content(TITLE, 'title-sintel-kept');
  assert.ok(keptDetail.template === 'detail');
  if (keptDetail.template === 'detail') {
    assert.deepEqual(keptDetail.detail.status, { text: 'kept', state: 'success' });
    assert.deepEqual(keptDetail.detail.actions.map((a) => [a.key, a.danger, a.confirm]), [
      ['let-go', true, 'Let go of Sintel? It leaves the titles you kept.'],
    ]);
    assert.deepEqual(keptDetail.detail.sections.map((s) => s.title), ['more open titles', 'also kept']);
  }
});

test('19.C8: a content of another template, addon or contribution than the list names is none - never half drawn', () => {
  const body = bodyOf('find-el');
  assert.equal(contentOf(body, MORE), null, 'another key');
  assert.equal(contentOf(body, { ...FIND, addon: 'other' }), null, 'another addon');
  assert.equal(contentOf({ ...body, template: 'list' }, FIND), null, 'another template');
  assert.equal(contentOf(null, FIND), null);
  assert.equal(contentOf([body], FIND), null);
  assert.equal(contentOf('cards', FIND), null);
  // A field the web doesn't know is ignored.
  const extra = contentOf({ ...body, colour: '#f00', items: body.items.map((i: object) => ({ ...i, size: 'huge' })) }, FIND);
  assert.deepEqual(extra, contentOf(body, FIND));
});

// ─── asking ──────────────────────────────────────────────────────────────────

test("19.C8: a content is asked at portal-api's route, with the values its place hands over in the query and the bearer in a header", () => {
  assert.equal(contentPath(FIND, { words: 'sin' }), '/api/portal/contributions/chino/sample/find?words=sin');
  assert.equal(contentPath(FIND, { words: 'the long way home' }), '/api/portal/contributions/chino/sample/find?words=the+long+way+home');
  assert.equal(contentPath(ABOUT, { title: 'demo-sintel' }), '/api/portal/contributions/chino/sample/about?title=demo-sintel');
  // A page for one thing: the values its open names, in one order.
  assert.equal(contentPath(TITLE, { kind: 'movie', id: '3' }), '/api/portal/contributions/chino/sample/title?id=3&kind=movie');
  assert.equal(contentPath(DISCOVER), '/api/portal/contributions/chino/sample/discover');
  // A value can't step out of the route.
  assert.equal(contentPath({ addon: 'a/../b', key: 'k?x' }, {}), '/api/portal/contributions/chino/a%2F..%2Fb/k%3Fx');
  // The addresses recorded are the ones the web asks.
  assert.equal(contentPath(FIND, { words: 'el' }), recorded('find-el').request.path);
  assert.equal(contentPath(TITLE, { kind: 'movie', id: '3' }).split('?')[0], recorded('title-sintel').request.path.split('?')[0]);

  assert.deepEqual(contentHeaders('tok', 'en-GB, de;q=0.9'), { Accept: 'application/json', Authorization: 'Bearer tok', 'Accept-Language': 'en-GB, de;q=0.9' });
  assert.deepEqual(contentHeaders('tok', ''), { Accept: 'application/json', Authorization: 'Bearer tok' });
});

/** A fetch that answers as the recorded answer `name` did, and notes what it was asked. */
function answering(name: string, asked: { path: string; headers: Record<string, string> }[] = []): ContentFetch {
  const r = recorded(name);
  return async (path, init) => {
    asked.push({ path, headers: init.headers });
    return { status: r.status, json: async () => r.body };
  };
}

test('19.C8: what a read comes to: the content, the refusal, no answer, or an answer the web cannot draw', async () => {
  const asked: { path: string; headers: Record<string, string> }[] = [];
  const ok = await readContent(answering('title-sintel', asked), TITLE, { kind: 'movie', id: '3' }, 'tok', 'en');
  assert.equal(ok.phase, 'answered');
  assert.deepEqual(asked, [{ path: '/api/portal/contributions/chino/sample/title?id=3&kind=movie', headers: { Accept: 'application/json', Authorization: 'Bearer tok', 'Accept-Language': 'en' } }]);

  assert.deepEqual(await readContent(answering('title-failed'), TITLE, { kind: 'series', id: '3' }, 'tok', ''), { phase: 'failed', status: 502 });
  assert.deepEqual(await readContent(answering('title-bad-value'), TITLE, { kind: 'film', id: '3' }, 'tok', ''), { phase: 'failed', status: 400 });
  assert.deepEqual(await readContent(answering('no-such'), { ...TITLE, key: 'nope' }, {}, 'tok', ''), { phase: 'failed', status: 404 });
  assert.deepEqual(await readContent(answering('about-no-title'), ABOUT, { title: 'demo-nothing' }, 'tok', ''), { phase: 'failed', status: 404 });
  const unreachable: ContentFetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  assert.deepEqual(await readContent(unreachable, TITLE, {}, 'tok', ''), { phase: 'failed', status: null });
  const unreadable: ContentFetch = async () => ({ status: 200, json: async () => JSON.parse('<html>') });
  assert.deepEqual(await readContent(unreadable, TITLE, {}, 'tok', ''), { phase: 'failed', status: 0 });
  // Another template's content, under this contribution, is the addon's failure.
  assert.deepEqual(await readContent(answering('kept'), TITLE, {}, 'tok', ''), { phase: 'failed', status: 0 });
});

// ─── each template's states (19.12) ──────────────────────────────────────────

test('19.C8: cards - loading, empty and failed show nothing in a group or a section; a too-long text is cut; a missing picture is the stand-in', () => {
  for (const place of ['group', 'section'] as const) {
    assert.deepEqual(loading(place), [{ shows: 'nothing' }, { shows: 'nothing' }], place);
    assert.deepEqual(shownFor(place, answered(content(FIND, 'find-none')), ADDON, true), { shows: 'nothing' }, place);
    assert.deepEqual(shownFor(place, { phase: 'failed', status: 502 }, ADDON, true), { shows: 'nothing' }, place);
    assert.deepEqual(shownFor(place, { phase: 'failed', status: null }, ADDON, true), { shows: 'nothing' }, place);
  }
  const shown = shownFor('group', answered(content(FIND, 'find-sintel')), ADDON, false);
  assert.equal(shown.shows, 'content');

  const body = bodyOf('more-sintel');
  body.items[0].title = LONG;
  body.items[0].line = LONG;
  body.items[0].badge = { text: 'a very long badge', tone: 'violet' };
  delete body.items[1].picture;
  body.items[2].picture = 'https://elsewhere.example/poster.png';
  const got = contentOf(body, MORE);
  assert.ok(got?.template === 'cards');
  if (got?.template !== 'cards') return;
  const [first, second, third] = got.items;
  assert.equal(Array.from(first.title).length, CONTENT_LIMITS.cardTitle);
  assert.ok(first.title.endsWith(CUT));
  assert.equal(Array.from(first.line).length, CONTENT_LIMITS.cardLine);
  assert.deepEqual(first.badge, { text: 'a very long…', tone: 'neutral' });
  assert.equal(second.picture, '');
  assert.equal(third.picture, '');
  // A card without a title can't be named, and is left out; 20 at the most.
  body.items = [{ line: '2010' }, ...Array.from({ length: 30 }, (_, i) => ({ title: `card ${i}` }))];
  const capped = contentOf(body, MORE);
  assert.ok(capped?.template === 'cards');
  if (capped?.template === 'cards') {
    assert.equal(capped.items.length, CONTENT_LIMITS.cards);
    assert.equal(capped.items[0].title, 'card 0');
  }
});

test('19.C8: facts - loading, empty and failed show nothing in a section; a too-long text is cut; a fact without its value is left out', () => {
  assert.deepEqual(loading('section'), [{ shows: 'nothing' }, { shows: 'nothing' }]);
  // The sample knows nothing of a title it doesn't hold: no facts, no section.
  const none = content(ABOUT, 'about-unknown');
  assert.ok(isEmpty(none));
  assert.deepEqual(shownFor('section', answered(none), ADDON, true), { shows: 'nothing' });
  assert.deepEqual(shownFor('section', { phase: 'failed', status: 504 }, ADDON, true), { shows: 'nothing' });
  assert.deepEqual(shownFor('section', answered(content(ABOUT, 'about-series')), ADDON, true).shows, 'content');

  const body = bodyOf('about-series');
  body.facts[0].label = LONG;
  body.facts[0].text = LONG;
  body.facts[1].text = '';
  body.facts[2] = { label: 'when', time: 'yesterday' };
  body.facts.push({ label: 'kept', time: '2026-10-28T09:00:00Z' }, ...Array.from({ length: 9 }, (_, i) => ({ label: `fact ${i}`, text: `${i}` })));
  const got = contentOf(body, ABOUT);
  assert.ok(got?.template === 'facts');
  if (got?.template !== 'facts') return;
  assert.equal(Array.from(got.facts[0].label).length, CONTENT_LIMITS.factLabel);
  assert.equal(Array.from(got.facts[0].text).length, CONTENT_LIMITS.factText);
  assert.deepEqual(got.facts[1], { label: 'kept', text: '', time: '2026-10-28T09:00:00Z' });
  assert.equal(got.facts.length, CONTENT_LIMITS.facts);
});

test('19.C8: rows - a page loads blank then grey; nothing in every row says so with the addon sentence; a page that failed says why; long texts cut; missing pictures', () => {
  assert.deepEqual(loading('page'), [{ shows: 'nothing' }, { shows: 'blocks' }]);
  assert.equal(BLOCKS_AFTER_MS, 400);
  const body = bodyOf('discover');
  const empty = contentOf({ ...body, rows: body.rows.map((r: object) => ({ ...r, items: [] })) }, DISCOVER)!;
  assert.deepEqual(shownFor('page', answered(empty), ADDON, true), { shows: 'empty', sentence: 'Nothing to discover yet.' });
  assert.deepEqual(shownFor('page', answered(contentOf({ ...body, rows: [], empty: undefined }, DISCOVER)!), ADDON, true), { shows: 'empty', sentence: '' });
  assert.deepEqual(shownFor('page', { phase: 'failed', status: 502 }, ADDON, true), { shows: 'failed', reason: 'Sample addon didn\'t answer.' });

  body.rows[0].title = LONG;
  body.rows[1].items[0].badge.text = LONG;
  delete body.rows[0].items[0].picture;
  body.rows[0].items[1].picture = '/api/portal/contributions/chino/other/pictures/s1.abc';
  body.rows.push(...Array.from({ length: 8 }, (_, i) => ({ title: `row ${i}`, items: [{ title: 't' }] })));
  const got = contentOf(body, DISCOVER);
  assert.ok(got?.template === 'rows');
  if (got?.template !== 'rows') return;
  assert.equal(Array.from(got.rows[0].title).length, CONTENT_LIMITS.rowTitle);
  assert.equal(Array.from(got.rows[1].items[0].badge!.text).length, CONTENT_LIMITS.badge);
  assert.equal(got.rows[0].items[0].picture, '');
  assert.equal(got.rows[0].items[1].picture, '', "another addon's picture");
  assert.equal(got.rows.length, CONTENT_LIMITS.pageRows);
});

test('19.C8: list - blank then grey while it loads; "nothing here yet" and the addon sentence; couldn\'t load; long texts cut; missing pictures', () => {
  assert.deepEqual(loading('page'), [{ shows: 'nothing' }, { shows: 'blocks' }]);
  assert.deepEqual(shownFor('page', answered(content(KEPT, 'kept-empty')), ADDON, true), {
    shows: 'empty',
    sentence: 'Keep a title on its page, and it is listed here.',
  });
  assert.deepEqual(shownFor('page', { phase: 'failed', status: 504 }, ADDON, true), { shows: 'failed', reason: "Sample addon didn't answer." });
  assert.deepEqual(shownFor('page', { phase: 'failed', status: null }, ADDON, true), { shows: 'failed', reason: "Can't reach the server." });
  assert.deepEqual(shownFor('page', { phase: 'failed', status: 404 }, ADDON, true), { shows: 'gone' });

  const body = bodyOf('kept');
  const row = body.items[0];
  row.title = LONG;
  row.line = LONG;
  row.note = LONG;
  row.status = { text: LONG, state: 'unknown' };
  row.time = 'not a time';
  delete row.picture;
  body.items[1].picture = 'data:image/png;base64,AAAA';
  body.items[2].picture = 'javascript:alert(1)';
  body.items[2].actions = [{ key: 'let-go', with: { id: 3 } }, { key: 'Bad Key', label: 'x' }];
  body.items.push(...Array.from({ length: 60 }, (_, i) => ({ title: `row ${i}` })));
  const got = contentOf(body, KEPT);
  assert.ok(got?.template === 'list');
  if (got?.template !== 'list') return;
  const first = got.items[0];
  assert.equal(Array.from(first.title).length, CONTENT_LIMITS.itemTitle);
  assert.equal(Array.from(first.line).length, CONTENT_LIMITS.itemLine);
  assert.equal(Array.from(first.note).length, CONTENT_LIMITS.itemNote);
  assert.deepEqual(first.status, { text: plainText(LONG, CONTENT_LIMITS.status), state: 'neutral' });
  assert.equal(first.time, '');
  assert.equal(first.picture, '');
  assert.equal(got.items[1].picture, '');
  assert.equal(got.items[2].picture, '');
  // An action without a label, or with a key of no shape, is not offered.
  assert.deepEqual(got.items[2].actions, []);
  assert.equal(got.items.length, CONTENT_LIMITS.listRows);
});

test('19.C8: detail - blank then grey; a page for one thing is never empty; couldn\'t load; long texts cut; a missing picture is the stand-in', () => {
  assert.deepEqual(loading('page'), [{ shows: 'nothing' }, { shows: 'blocks' }]);
  assert.deepEqual(shownFor('page', { phase: 'failed', status: 502 }, ADDON, true), { shows: 'failed', reason: "Sample addon didn't answer." });
  const bare = contentOf({ template: 'detail', addon: 'sample', key: 'title' }, TITLE)!;
  assert.equal(isEmpty(bare), false);
  assert.deepEqual(bare, { template: 'detail', detail: { title: '', picture: '', facts: [], text: '', status: null, progress: null, actions: [], sections: [] } });

  const body = bodyOf('title-sintel-kept');
  body.title = LONG;
  body.text = LONG.repeat(2);
  body.facts[0].text = LONG;
  body.status.text = LONG;
  body.actions[0].label = LONG;
  body.actions[0].confirm = LONG;
  body.actions.push({ key: 'one', label: 'one', with: {} }, { key: 'two', label: 'two', with: {} }, { key: 'three', label: 'three', with: {} });
  body.picture = '//elsewhere.example/poster.png';
  body.sections.push(...Array.from({ length: 5 }, (_, i) => ({ title: `section ${i}`, items: [{ title: 't' }] })));
  const got = contentOf(body, TITLE);
  assert.ok(got?.template === 'detail');
  if (got?.template !== 'detail') return;
  const d = got.detail;
  assert.equal(Array.from(d.title).length, CONTENT_LIMITS.detailTitle);
  assert.equal(Array.from(d.text).length, CONTENT_LIMITS.detailText);
  assert.equal(Array.from(d.facts[0].text).length, CONTENT_LIMITS.detailFact);
  assert.equal(Array.from(d.status!.text).length, CONTENT_LIMITS.status);
  assert.equal(Array.from(d.actions[0].label).length, CONTENT_LIMITS.actionLabel);
  assert.equal(Array.from(d.actions[0].confirm).length, CONTENT_LIMITS.actionAsk);
  assert.equal(d.actions.length, CONTENT_LIMITS.actions);
  assert.equal(d.sections.length, CONTENT_LIMITS.sections);
  assert.equal(d.picture, '');
});

// ─── plain text, and pictures from one address alone ─────────────────────────

test('19.C8: every text is plain: kept as written, what would steer it a space, cut with "…" at its limit', () => {
  assert.equal(plainText('<b>Sintel</b> & <script>x</script>', 80), '<b>Sintel</b> & <script>x</script>');
  assert.equal(plainText('one\ntwo\tthree', 80), 'one two three');
  assert.equal(plainText('a\u202Eb\u2066c\u2028d\u200Fe', 80), 'a b c d e');
  assert.equal(plainText('Sintel', 6), 'Sintel');
  assert.equal(plainText('Sintel!', 6), 'Sinte…');
  // Characters, not code units: an emoji counts once.
  assert.equal(plainText('🎬🎬🎬', 2), '🎬…');
  assert.equal(plainText('   ', 10), '');
  assert.equal(plainText(42, 10), '');
  assert.equal(plainText({ text: 'x' }, 10), '');
});

test('19.C8: a picture comes from the address portal-api sealed for the addon and from nowhere else', () => {
  for (const name of ['find-el', 'more-sintel', 'discover', 'kept', 'title-sintel']) {
    for (const [, address] of JSON.stringify(recorded(name).body).matchAll(/"picture":"([^"]+)"/g)) {
      assert.equal(pictureOf(address, 'sample'), address, name);
    }
  }
  assert.equal(pictureOf(A_SEAL, 'sample'), A_SEAL);
  for (const elsewhere of [
    undefined,
    '',
    'https://elsewhere.example/poster.png',
    '//elsewhere.example/poster.png',
    'http://localhost/api/portal/contributions/chino/sample/pictures/s1.abc',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    '/api/apps/pictures/sintel.png',
    '/api/portal/apps/sample/api/apps/pictures/sintel.png',
    '/api/portal/contributions/chino/other/pictures/s1.abc',
    '/api/portal/contributions/chino/sample/pictures/',
    '/api/portal/contributions/chino/sample/pictures/../../../config',
    '/api/portal/contributions/chino/sample/pictures/s1.abc?x=1',
    '/api/portal/contributions/chino/sample/pictures/s1.abc#x',
    '/api/portal/contributions/chino/sample/pictures/s1 abc',
    // Dot segments, which a browser resolves to another address, and seals of no shape portal-api writes.
    '/api/portal/contributions/chino/sample/pictures/.',
    '/api/portal/contributions/chino/sample/pictures/..',
    '/api/portal/contributions/chino/sample/pictures/...',
    '/api/portal/contributions/chino/sample/pictures/s1.',
    '/api/portal/contributions/chino/sample/pictures/s1..',
    '/api/portal/contributions/chino/sample/pictures/abc',
    '/api/portal/contributions/chino/sample/pictures/s1.a.b',
    '/api/portal/contributions/chino/sample/pictures/s1.a~b',
  ]) {
    assert.equal(pictureOf(elsewhere, 'sample'), '', String(elsewhere));
  }
  // An addon whose key needs no escaping has its own pictures alone.
  assert.equal(pictureOf('/api/portal/contributions/chino/sample-two/pictures/s1.a', 'sample'), '');
});

test('19.C8: what a card or a row opens: a library title, or a page for one thing with its values as text', () => {
  const body = bodyOf('find-el');
  const list = bodyOf('kept');
  /** What a card opens; 'left out' where the card isn't drawn at all. */
  const opens = (open: unknown) => {
    const got = contentOf({ ...body, items: [{ title: 't', open }] }, FIND);
    return got?.template === 'cards' ? (got.items[0]?.open ?? (got.items.length ? null : 'left out')) : undefined;
  };
  /** The same for a list's row. */
  const rowOpens = (open: unknown) => {
    const got = contentOf({ ...list, items: [{ title: 't', open }] }, KEPT);
    return got?.template === 'list' ? (got.items[0]?.open ?? (got.items.length ? null : 'left out')) : undefined;
  };
  const steer = String.fromCodePoint(0x202e);
  for (const at of [opens, rowOpens]) {
    assert.deepEqual(at({ item: 'demo-sintel' }), { item: 'demo-sintel' });
    assert.deepEqual(at({ item: 'tmdb:45745' }), { item: 'tmdb:45745' });
    assert.deepEqual(at({ key: 'title', with: { kind: 'movie', id: '3' } }), { key: 'title', with: { kind: 'movie', id: '3' } });
    // No open: the card or the row is drawn, and opens nothing.
    assert.equal(at(undefined), null);
    assert.equal(at(null), null);
    // An open of no shape the chapter allows would become an address: its card or row is left out.
    for (const bad of [
      { item: '' },
      { item: '../config' },
      { item: 'demo/sintel' },
      { item: 'demo sintel' },
      { item: 'demo?x=1' },
      { item: 'demo#x' },
      { item: '-demo' },
      { item: `demo${steer}` },
      { item: 'x'.repeat(256) },
      { item: 45745 },
      { key: 'title', with: { id: 3 } },
      { key: 'Title', with: {} },
      { key: 'title', with: { 'bad name': 'x' } },
      { key: 'title', with: { id: `3${steer}` } },
      { key: 'title', with: { id: 'x'.repeat(201) } },
      { key: 'title', with: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`v${i}`, 'x'])) },
      { key: 'title' },
      'https://elsewhere.example/',
      ['demo-sintel'],
    ]) {
      assert.equal(at(bad), 'left out', JSON.stringify(bad));
    }
    assert.deepEqual(at({ key: 'title', with: { id: 'x'.repeat(200) } }), { key: 'title', with: { id: 'x'.repeat(200) } });
  }
  // A plain "javascript:" is a catalog id of no shape too.
  assert.equal(opens({ item: 'javascript:alert(1)' }), 'left out');
});

test("19.C8: an action's values are texts or whole numbers, eight at the most; an action of another shape, or a key twice, is left out", () => {
  const body = bodyOf('kept');
  const actions = (list: unknown[]) => {
    const got = contentOf({ ...body, items: [{ title: 't', actions: list }] }, KEPT);
    return got?.template === 'list' ? got.items[0].actions.map((a) => `${a.key} ${JSON.stringify(a.with)}`) : [];
  };
  const a = (key: string, values?: unknown) => ({ key, label: key, ...(values === undefined ? {} : { with: values }) });
  assert.deepEqual(actions([a('ask', { id: 3, title: 'Sintel' }), a('none')]), ['ask {"id":3,"title":"Sintel"}', 'none {}']);
  for (const bad of [
    { nested: { id: 3 } },
    { list: [1, 2] },
    { flag: true },
    { half: 1.5 },
    { big: 2 ** 60 },
    { nothing: null },
    { 'bad name': 'x' },
    { steer: `x${String.fromCodePoint(0x2066)}` },
    { long: 'x'.repeat(201) },
    Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`v${i}`, i])),
    'id=3',
  ]) {
    assert.deepEqual(actions([a('bad', bad), a('ok', { id: 1 })]), ['ok {"id":1}'], JSON.stringify(bad));
  }
  assert.deepEqual(actions([a('ask', { id: 1 }), a('ask', { id: 2 }), a('drop', {})]), ['ask {"id":1}', 'drop {}']);
});

test("19.C8: the limits are schema 1's, as 19.3.5 writes them", () => {
  assert.deepEqual(
    { ...CONTENT_LIMITS },
    {
      cards: 20,
      listRows: 50,
      pageRows: 6,
      facts: 6,
      sections: 4,
      actions: 3,
      rowTitle: 40,
      cardTitle: 80,
      cardLine: 40,
      badge: 12,
      itemTitle: 80,
      itemLine: 40,
      itemNote: 80,
      status: 24,
      factLabel: 24,
      factText: 80,
      detailTitle: 120,
      detailFact: 40,
      detailText: 600,
      actionLabel: 24,
      actionAsk: 200,
      actionToast: 120,
      empty: 120,
      values: 8,
      value: 200,
    },
  );
});

// ─── words and times ─────────────────────────────────────────────────────────

test('19.C8: the words of the states, in the words of section 19.13', () => {
  assert.equal(NOTHING_HERE_YET, 'nothing here yet');
  assert.equal(COULDNT_LOAD_PAGE, "couldn't load this page");
  assert.equal(didntAnswer('requests'), "requests didn't answer.");
  assert.equal(failedReason(502, 'requests'), "requests didn't answer.");
  assert.equal(failedReason(0, 'requests'), "requests didn't answer.");
  // Where the server itself can't be reached, chapter 17's sentence.
  assert.equal(failedReason(null, 'requests'), "Can't reach the server.");
});

test("19.C8: times are written in the person's language: how long ago in a list, a day in facts", () => {
  const now = Date.parse('2026-12-10T18:00:00Z');
  assert.equal(agoText('2026-12-10T17:59:30Z', now, 'en-GB'), 'now');
  assert.equal(agoText('2026-12-10T17:55:00Z', now, 'en-GB'), '5m');
  assert.equal(agoText('2026-12-10T15:00:00Z', now, 'en-GB'), '3h');
  assert.equal(agoText('2026-12-08T18:00:00Z', now, 'en-GB'), '2d');
  // A week is where the age becomes a day, as on the bell.
  assert.equal(agoText('2026-12-04T18:00:00Z', now, 'en-GB'), '6d');
  assert.equal(agoText('2026-12-03T18:00:01Z', now, 'en-GB'), '6d');
  assert.equal(agoText('2026-12-03T18:00:00Z', now, 'en-GB'), '3 Dec');
  assert.equal(agoText('2026-12-02T18:00:00Z', now, 'en-GB'), '2 Dec');
  assert.equal(agoText('2026-10-28T12:00:00Z', now, 'en-GB'), '28 Oct');
  assert.equal(agoText('2026-10-28T12:00:00Z', now, 'en-US'), 'Oct 28');
  assert.equal(dayText('2026-10-28T12:00:00Z', now, 'de'), '28. Okt.');
  assert.equal(dayText('2025-10-28T12:00:00Z', now, 'en-GB'), '28 Oct 2025');
  assert.equal(agoText('not a time', now, 'en-GB'), '');
});

// ─── the components ──────────────────────────────────────────────────────────

const ADDONS = new URL('../components/addons/', import.meta.url);
const source = (file: string) => readFileSync(new URL(file, ADDONS), 'utf8');

test('19.C8: the templates draw every text as text, and a picture only through the stand-in that replaces it', () => {
  for (const file of readdirSync(ADDONS)) {
    const s = source(file);
    assert.doesNotMatch(s, /dangerouslySetInnerHTML|innerHTML/, file);
    // No <img> of its own: a picture is drawn by AddonPicture alone.
    assert.doesNotMatch(s, /<img\b/, file);
  }
  const parts = source('AddonParts.tsx');
  assert.match(parts, /<FadeImage\s+src=\{src \|\| undefined\}\s+alt=""\s+fallbackTitle=\{title\}/);
  assert.match(parts, /label=\{`actions for \$\{title\}`\}/);
  assert.match(parts, /buttonClassName="w-12 h-12 /, "the menu's touch area");
  assert.match(parts, /<span className="sr-only">\{status\.state\}: <\/span>/);
  assert.match(parts, /title=\{NOTHING_HERE_YET\}/);
  assert.match(parts, /title=\{COULDNT_LOAD_PAGE\}/);
  assert.match(parts, /\{TRY_AGAIN\}/);
  assert.match(parts, /className=\{ROW_CARD_WIDTH\}/, "cards at the library's posters' width");
  // Inside a card's button the stand-in is a span, as a button holds.
  assert.match(parts, /fallbackTitle=\{title\}\s+fallbackAs="span"/);
  const templates = source('AddonTemplates.tsx');
  assert.match(templates, /min-h-16 md:min-h-14/, "a list's row: 64 px on a phone, 56 px on a computer");
  // A list's row is named by its title, and described by the rest.
  assert.match(templates, /aria-labelledby=\{`\$\{id\}-title`\}\s+aria-describedby=\{described\}/);
  for (const picture of templates.match(/<AddonPicture [^>]*>/g) ?? []) assert.match(picture, /src=\{(item|detail)\.picture\}/);
});

test('19.C8: a place asks for its content when it opens, with the tab\'s bearer, and keeps it no longer than it shows', () => {
  const hook = readFileSync(new URL('../hooks/useContributionContent.ts', import.meta.url), 'utf8');
  assert.match(hook, /if \(!bearer \|\| !tabMayWrite\(bearer\)\) return;/);
  assert.match(hook, /askContent\(\(path, init\) => fetch\(path, init\), c, values, place, bearer, languages, window, setRead\)/);
  assert.match(hook, /window\.setTimeout\(\(\) => \{\s*if \(live\) setWaited\(true\);\s*\}, BLOCKS_AFTER_MS\)/);
  assert.match(hook, /\[address, signedIn, asked\]/);
  assert.doesNotMatch(hook, /localStorage|sessionStorage|indexedDB/);
  const place = source('AddonContent.tsx');
  assert.match(place, /useContributionContent\(contribution, values, place\)/);
  assert.match(place, /<AddonFailed reason=\{shown\.reason\} onRetry=\{retry\} \/>/);
});

test('19.C8: every text of a template follows the browser\'s text size: no size in pixels', () => {
  for (const file of readdirSync(ADDONS)) {
    const s = source(file);
    assert.doesNotMatch(s, /\btext-\[[0-9.]+px\]/, file);
    assert.doesNotMatch(s, /\b(leading|tracking)-\[[0-9.]+px\]/, file);
  }
  const templates = source('AddonTemplates.tsx');
  // A list's row: its title over its line, at any size the person reads at.
  assert.match(templates, /text-\[0\.9375rem\] font-medium text-chino-fg truncate">\s*\{item\.title\}/);
  assert.match(templates, /font-mono text-xs text-chino-dim truncate">\s*\{item\.line\}/);
});

test("19.C8: a row's menu takes its keys itself: round with the arrows, Home and End, Escape back to its trigger, Tab on", () => {
  assert.deepEqual(menuMove('ArrowDown', 0, 3), { focus: 1 });
  assert.deepEqual(menuMove('ArrowDown', 2, 3), { focus: 0 });
  assert.deepEqual(menuMove('ArrowUp', 0, 3), { focus: 2 });
  assert.deepEqual(menuMove('ArrowUp', 2, 3), { focus: 1 });
  assert.deepEqual(menuMove('Home', 2, 3), { focus: 0 });
  assert.deepEqual(menuMove('End', 0, 3), { focus: 2 });
  assert.deepEqual(menuMove('ArrowDown', -1, 3), { focus: 0 });
  assert.deepEqual(menuMove('ArrowUp', -1, 3), { focus: 2 });
  assert.deepEqual(menuMove('Escape', 1, 3), { close: 'back' });
  assert.deepEqual(menuMove('Tab', 1, 3), { close: 'on' });
  assert.equal(menuMove('a', 1, 3), null);
  assert.equal(menuMove('Enter', 1, 3), null, 'Enter presses the item itself');
});

test("19.C8: the review's keyboard path: a menu Tab leaves is closed, and the next row's opens alone and keeps its own keys", () => {
  // Three actions in each row's menu; the menus as the page has them.
  const menus = openMenus();
  const row = (name: string) => {
    let open = false;
    let at = 0;
    const close = () => {
      open = false;
      menus.closed(close);
    };
    return {
      name,
      get open() {
        return open;
      },
      get at() {
        return at;
      },
      press() {
        open = true;
        at = 0;
        menus.opened(close);
      },
      key(k: string) {
        const move = menuMove(k, at, 3);
        if (!move) return;
        if ('focus' in move) at = move.focus;
        else close();
      },
    };
  };
  const one = row('Pioneer One');
  const two = row('Sintel');
  // Enter on "actions for Pioneer One": its menu opens on its first item.
  one.press();
  one.key('ArrowDown');
  one.key('ArrowDown');
  assert.equal(one.at, 2);
  one.key('Home');
  assert.equal(one.at, 0);
  // Tab leaves the menu: it closes.
  one.key('Tab');
  assert.equal(one.open, false);
  // Enter on the next row's trigger: that menu alone is open, and its keys are its own.
  two.press();
  assert.deepEqual([one.open, two.open], [false, true]);
  two.key('ArrowDown');
  assert.equal(two.at, 1);
  two.key('ArrowDown');
  assert.equal(two.at, 2);
  two.key('ArrowUp');
  assert.equal(two.at, 1);
  // Opening one while another is open - a mouse on another row - closes the other.
  one.press();
  assert.deepEqual([one.open, two.open], [true, false]);
  one.key('Escape');
  assert.deepEqual([one.open, two.open], [false, false]);
  // The app's menus are one such page-wide set.
  assert.equal(typeof MENUS.opened, 'function');

  // The menu itself is wired so: its keys on its own element, never the page's; one item a stop of Tab;
  // closed when the focus goes elsewhere; one open at a time.
  // The row's menu is the app's action menu, named "actions for" its title.
  const parts = source('AddonParts.tsx');
  assert.match(parts, /<ActionMenu\s+label=\{`actions for \$\{title\}`\}\s+count=\{shown\.length\}/);
  const menu = source('../ActionMenu.tsx');
  assert.doesNotMatch(menu, /document\.addEventListener\('keydown'/);
  assert.match(menu, /role="menu"\s+aria-label=\{label\}\s+onKeyDown=\{onKeyDown\}/);
  assert.match(menu, /const move = menuMove\(e\.key, at, count\);/);
  assert.match(menu, /tabIndex: i === at \? 0 : -1,/);
  assert.match(menu, /if \(open && to && !box\.current\?\.contains\(to\)\) setOpen\(false\);/);
  assert.match(menu, /MENUS\.opened\(shut\);/);
  assert.match(menu, /MENUS\.closed\(shut\);/);
});
