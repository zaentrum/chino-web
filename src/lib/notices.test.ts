// node --test (type stripping, Node >= 22.18): the notices as chino-api
// answers them, where one may lead, and the list after each change.
// Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NOTICES_PATH,
  ageText,
  badgeText,
  bellLabel,
  fromText,
  loadNotices,
  markAllRead,
  markRead,
  noticeChangeRoute,
  noticeHref,
  noticeItemPath,
  noticeListOf,
  noticePagePath,
  noticeTarget,
  noticesAnswer,
  openedAt,
  OPEN_PAGE,
  removeNotice,
  sendNoticeChange,
  targetWords,
  type Notice,
  type NoticeCall,
  type NoticeList,
  type PagesKnown,
} from './notices.ts';
import { STORED_PREFIX, contributionListOf, contributionsStore, type Contribution, type ListAnswer } from './contributions.ts';
import { addonPageRoute, openAddress, pageLookup } from './addonPages.ts';
import { CONTENT_LIMITS } from './contributionContent.ts';

const page = 'https://media.example.org/chino/';
const now = Date.parse('2026-10-05T08:00:00Z');

const notice = (over: Partial<Notice> = {}): Notice => ({
  id: '00000001-0000-4000-8000-000000000001',
  addon: 'example',
  addonTitle: 'Example',
  addonIcon: 'puzzle',
  title: 'Your title is ready',
  body: 'It is in your library now.',
  link: '',
  itemId: '',
  open: null,
  createdAt: '2026-10-05T07:58:00Z',
  readAt: null,
  ...over,
});

/** No list of contributions: a server that offers none. */
const NO_PAGES: PagesKnown = { list: [], browserIsTab: true };

/** A fake chino-api: answers every call with [status] and [body] (JSON when
 *  an object, as writeJSON sends it; plain text when a string), and records
 *  what was sent. */
function fakeServer(status: number, body?: object | string) {
  const sent: { url: string; init: NoticeCall }[] = [];
  const fetch = async (url: string, init: NoticeCall): Promise<Response> => {
    sent.push({ url, init });
    if (body === undefined) return new Response(null, { status });
    if (typeof body === 'string') {
      return new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { sent, fetch };
}

const offline = async (): Promise<Response> => {
  throw new TypeError('Failed to fetch');
};

// What chino-api answers is read as it came: a notice without an id it would
// take back, or without a title, is none; a missing field is empty; and the
// unread count holds the unread notices listed.
test('a list is read defensively', () => {
  const got = noticeListOf({
    notices: [
      notice(),
      { id: 'x' },
      { title: 'no id' },
      null,
      'a string',
      { id: 'y', title: 'bare', readAt: '2026-10-05T07:59:00Z', link: 7 },
    ],
    unread: 1,
    available: true,
  });
  assert.equal(got.notices.length, 2);
  assert.equal(got.notices[1].link, '');
  assert.equal(got.notices[1].readAt, '2026-10-05T07:59:00Z');
  assert.equal(got.notices[1].addonTitle, '');
  assert.equal(got.unread, 1);
  assert.deepEqual(noticeListOf(null), { notices: [], unread: 0 });
  assert.deepEqual(noticeListOf({ notices: 'no' }), { notices: [], unread: 0 });
  // An unread count below what is listed unread is not believed.
  assert.equal(noticeListOf({ notices: [notice(), notice({ id: 'b' })], unread: 0 }).unread, 2);
  assert.equal(noticeListOf({ notices: [notice()], unread: -3 }).unread, 1);
  assert.equal(noticeListOf({ notices: [], unread: 7 }).unread, 7);
  // The order is chino-api's: newest first.
  assert.deepEqual(
    noticeListOf({ notices: [notice({ id: 'new' }), notice({ id: 'old' })] }).notices.map((n) => n.id),
    ['new', 'old'],
  );
});

test('a notice whose id chino-api would not take back is none: nothing else goes into a path', () => {
  for (const id of ['..', '.', 'a/b', '../me', 'a%2Fb', 'a?b', 'a#b', 'a b', 'x'.repeat(65), 7]) {
    assert.equal(noticeListOf({ notices: [notice({ id: id as string })] }).notices.length, 0, String(id));
  }
  assert.equal(noticeListOf({ notices: [notice({ id: 'x'.repeat(64) })] }).notices.length, 1);
});

// chino-api answers the list 200 whatever happens behind it; available false
// says portal-api did not answer, and its empty list says nothing.
test('a list only where chino-api says portal-api answered', () => {
  assert.deepEqual(noticesAnswer({ notices: [notice()], unread: 1, available: true }), {
    kind: 'list',
    list: { notices: [notice()], unread: 1 },
  });
  for (const body of [
    { notices: [], unread: 0, available: false },
    { notices: [notice()], unread: 1, available: false },
    { notices: [notice()], unread: 1 },
    { notices: [notice()], unread: 1, available: 'true' },
    null,
    'a string',
    [],
  ]) {
    assert.deepEqual(noticesAnswer(body), { kind: 'unavailable' }, JSON.stringify(body));
  }
});

test('the list is asked for with the bearer in the header, never in the URL', async () => {
  const server = fakeServer(200, { notices: [], unread: 0, available: true });
  await loadNotices({ token: 'tok-secret', fetch: server.fetch });
  assert.equal(server.sent.length, 1);
  const [{ url, init }] = server.sent;
  assert.equal(url, NOTICES_PATH);
  assert.equal(url, '/api/v1/notices');
  assert.equal(init.method, 'GET');
  assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer tok-secret');
  assert.equal(url.includes('tok-secret'), false);
  assert.equal(url.includes('stream='), false);
});

test('what each answer to the list comes to', async () => {
  const listed = fakeServer(200, { notices: [notice()], unread: 1, available: true });
  assert.deepEqual(await loadNotices({ token: 't', fetch: listed.fetch }), {
    kind: 'list',
    list: { notices: [notice()], unread: 1 },
  });
  // No portal-api behind chino-api, or one that does not answer: nothing to show.
  const down = fakeServer(200, { notices: [], unread: 0, available: false });
  assert.deepEqual(await loadNotices({ token: 't', fetch: down.fetch }), { kind: 'unavailable' });
  // A chino-api older than notices.
  const old = fakeServer(404, '404 page not found\n');
  assert.deepEqual(await loadNotices({ token: 't', fetch: old.fetch }), { kind: 'unavailable' });
  // A page in place of JSON.
  const page200 = fakeServer(200, '<!doctype html><title>chino</title>');
  assert.deepEqual(await loadNotices({ token: 't', fetch: page200.fetch }), { kind: 'unavailable' });
  // No answer from chino-api: the app keeps what it shows.
  for (const status of [401, 500, 502, 503]) {
    const failing = fakeServer(status, 'upstream connect error\n');
    assert.deepEqual(await loadNotices({ token: 't', fetch: failing.fetch }), { kind: 'failed' }, String(status));
  }
  assert.deepEqual(await loadNotices({ token: 't', fetch: offline }), { kind: 'failed' });
});

test('each change goes to its route, and only with an id chino-api takes', () => {
  const id = '00000001-0000-4000-8000-000000000001';
  assert.deepEqual(noticeChangeRoute({ kind: 'read', id }), { method: 'POST', path: `/api/v1/notices/${id}/read` });
  assert.deepEqual(noticeChangeRoute({ kind: 'read-all' }), { method: 'POST', path: '/api/v1/notices/read-all' });
  assert.deepEqual(noticeChangeRoute({ kind: 'delete', id }), { method: 'DELETE', path: `/api/v1/notices/${id}` });
  for (const bad of ['', '..', '../../me', 'a/b', 'a%2F..', 'a?b', 'x'.repeat(65)]) {
    assert.equal(noticeChangeRoute({ kind: 'read', id: bad }), null, bad);
    assert.equal(noticeChangeRoute({ kind: 'delete', id: bad }), null, bad);
  }
});

test('a change is sent with the bearer in the header, and kept alive past the page', async () => {
  const server = fakeServer(200, { unread: 0 });
  assert.equal(await sendNoticeChange({ token: 'tok-secret', change: { kind: 'read', id: 'a-1' }, fetch: server.fetch }), true);
  const [{ url, init }] = server.sent;
  assert.equal(url, '/api/v1/notices/a-1/read');
  assert.equal(init.method, 'POST');
  assert.equal(init.keepalive, true);
  assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer tok-secret');
  assert.equal(url.includes('tok-secret'), false);
  // A delete answers 204.
  const deleted = fakeServer(204);
  assert.equal(await sendNoticeChange({ token: 't', change: { kind: 'delete', id: 'a-1' }, fetch: deleted.fetch }), true);
  assert.equal(deleted.sent[0].init.method, 'DELETE');
});

// A change chino-api did not make leaves the app to read the list again.
test('a change chino-api did not make is false, never a throw', async () => {
  for (const [status, body] of [
    [404, { error: 'not_found', message: 'No such notice.' }],
    [502, { error: 'notices_unavailable', message: 'Notices cannot be changed right now. Try again later.' }],
    [503, { error: 'notices_unavailable', message: 'This server keeps no notices.' }],
    [401, 'unauthorized\n'],
  ] as const) {
    const server = fakeServer(status, body);
    assert.equal(await sendNoticeChange({ token: 't', change: { kind: 'read-all' }, fetch: server.fetch }), false, String(status));
  }
  assert.equal(await sendNoticeChange({ token: 't', change: { kind: 'read', id: 'a' }, fetch: offline }), false);
  // An id chino-api would not take is not sent at all.
  const server = fakeServer(200, { unread: 0 });
  assert.equal(await sendNoticeChange({ token: 't', change: { kind: 'delete', id: '../me' }, fetch: server.fetch }), false);
  assert.equal(server.sent.length, 0);
});

test('the bell says how many are unread', () => {
  assert.equal(badgeText(0), '');
  assert.equal(badgeText(-1), '');
  assert.equal(badgeText(Number.NaN), '');
  assert.equal(badgeText(1), '1');
  assert.equal(badgeText(99), '99');
  assert.equal(badgeText(100), '99+');
  assert.equal(bellLabel(0), 'Notices');
  assert.equal(bellLabel(3), 'Notices, 3 unread');
});

test('a notice says whom it is from and when', () => {
  assert.equal(fromText(notice()), 'Example');
  assert.equal(fromText(notice({ addonTitle: '  ' })), 'example');
  assert.equal(fromText(notice({ addonTitle: '', addon: '' })), 'An addon');
  assert.equal(ageText('2026-10-05T07:59:30Z', now), 'now');
  // A clock a little ahead of the browser's is now, too.
  assert.equal(ageText('2026-10-05T08:00:20Z', now), 'now');
  assert.equal(ageText('2026-10-05T07:55:00Z', now), '5m');
  assert.equal(ageText('2026-10-05T05:00:00Z', now), '3h');
  assert.equal(ageText('2026-10-03T08:00:00Z', now), '2d');
  // From a week on, its day in the browser's time zone, whichever that is.
  const localNoon = (month: number, day: number) => new Date(2026, month - 1, day, 12).toISOString();
  assert.equal(ageText(localNoon(9, 12), now), 'Sep 12');
  assert.equal(ageText(localNoon(7, 28), now), 'Jul 28');
  assert.equal(ageText('not a time', now), '');
  assert.equal(ageText('', now), '');
});

// A link is followed only to an http(s) page of this origin: what the
// server's rule takes, and nothing it refuses — checked again here, since the
// app is where it is clicked. The portal's bell holds the same table.
test('a link leads only to this server', () => {
  for (const [link, want] of [
    ['/portal/app/example', 'https://media.example.org/portal/app/example'],
    ['/portal/app/example?q=x#/ready', 'https://media.example.org/portal/app/example?q=x#/ready'],
    ['https://media.example.org/portal/app/example', 'https://media.example.org/portal/app/example'],
    ['HTTPS://MEDIA.EXAMPLE.ORG/x', 'https://media.example.org/x'],
    ['  /x  ', 'https://media.example.org/x'],
    // Into chino itself, as portal-api makes a path absolute on the instance.
    ['https://media.example.org/chino/i/item-1', 'https://media.example.org/chino/i/item-1'],
    ['/chino/search?q=a%20b', 'https://media.example.org/chino/search?q=a%20b'],
    // The default port is the same origin.
    ['https://media.example.org:443/x', 'https://media.example.org/x'],
  ] as const) {
    assert.equal(noticeHref(link, page), want, link);
  }
  for (const link of [
    '',
    'javascript:alert(document.cookie)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'https://elsewhere.example/x',
    'http://media.example.org/x', // another scheme is another origin
    'https://media.example.org:8443/x', // and another port
    'https://media.example.org.elsewhere.example/x',
    'https://elsewhere.example\\@media.example.org/x',
    '//elsewhere.example/x',
    '//media.example.org/x',
    '/\\elsewhere.example/x',
    '\\\\elsewhere.example/x',
    '/\t/elsewhere.example/x',
    'https://user:pass@media.example.org/x',
    'https://user@media.example.org/x',
    'portal/app/example',
    '?q=x',
    '#/x',
    'mailto:someone@example.org',
    'ftp://media.example.org/file',
  ]) {
    assert.equal(noticeHref(link, page), null, link);
  }
  // At the root of a server, as on a neutral install.
  assert.equal(noticeHref('/i/item-1', 'https://example.com/'), 'https://example.com/i/item-1');
  assert.equal(noticeHref('/i/item-1', 'not a page'), null);
});

test('an item opens on the item route, and only an id portal-api takes', () => {
  assert.equal(noticeItemPath('item-1'), '/i/item-1');
  assert.equal(noticeItemPath(' 4f3a9c1e-0b7a-4c55-9d1e-2a4f6b8c0d1e '), '/i/4f3a9c1e-0b7a-4c55-9d1e-2a4f6b8c0d1e');
  assert.equal(noticeItemPath('tmdb:603'), '/i/tmdb%3A603');
  assert.equal(noticeItemPath('a.b_c-d'), '/i/a.b_c-d');
  assert.equal(noticeItemPath('x'.repeat(128)), `/i/${'x'.repeat(128)}`);
  for (const id of ['', '..', '.hidden', '../me', 'a/b', 'a b', 'a?b', 'a#b', 'a%2Fb', '<b>', 'x'.repeat(129)]) {
    assert.equal(noticeItemPath(id), null, id);
  }
});

test('opening a notice leads to its item first, else to its link on this server', () => {
  assert.deepEqual(noticeTarget(notice({ itemId: 'item-1', link: '/portal/app/example' }), page, NO_PAGES), {
    kind: 'item',
    path: '/i/item-1',
  });
  assert.deepEqual(noticeTarget(notice({ link: '/portal/app/example' }), page, NO_PAGES), {
    kind: 'link',
    href: 'https://media.example.org/portal/app/example',
  });
  // An item that is none leaves the link.
  assert.deepEqual(noticeTarget(notice({ itemId: '../me', link: '/portal/app/example' }), page, NO_PAGES), {
    kind: 'link',
    href: 'https://media.example.org/portal/app/example',
  });
  // Neither: opening it only reads it.
  assert.equal(noticeTarget(notice(), page, NO_PAGES), null);
  assert.equal(noticeTarget(notice({ link: 'https://elsewhere.example/x' }), page, NO_PAGES), null);
  assert.equal(noticeTarget(notice({ link: 'javascript:alert(1)', itemId: '..' }), page, NO_PAGES), null);
});

test('reading, reading all and deleting keep the count', () => {
  const list: NoticeList = {
    notices: [notice({ id: 'a' }), notice({ id: 'b' }), notice({ id: 'c', readAt: '2026-10-05T07:00:00Z' })],
    unread: 2,
  };
  const read = markRead(list, 'a', '2026-10-05T08:00:00Z');
  assert.equal(read.unread, 1);
  assert.equal(read.notices[0].readAt, '2026-10-05T08:00:00Z');
  assert.equal(list.notices[0].readAt, null, 'the list it was given stays as it was');
  assert.equal(markRead(read, 'a', 'later').unread, 1, 'reading again changes nothing');
  assert.equal(markRead(read, 'c', 'later').notices[2].readAt, '2026-10-05T07:00:00Z');
  assert.equal(markRead(list, 'none', 'later').unread, 2);
  const all = markAllRead(list, 'now');
  assert.equal(all.unread, 0);
  assert.ok(all.notices.every((n) => n.readAt !== null));
  assert.equal(all.notices[2].readAt, '2026-10-05T07:00:00Z');
  assert.deepEqual(removeNotice(list, 'b').notices.map((n) => n.id), ['a', 'c']);
  assert.equal(removeNotice(list, 'b').unread, 1);
  assert.equal(removeNotice(list, 'c').unread, 2, 'a read one takes nothing off the count');
  assert.equal(removeNotice({ notices: [notice({ id: 'a' })], unread: 0 }, 'a').unread, 0);
});

// ─── 19.C13: a notification opens an addon's page ───────────────────────────
//
// Against what portal-api answered with the sample addon installed and five
// notices posted as its service account (harness/recorded/notices.json), and
// the person's list of contributions as it was answered (list.json), and
// after an admin switched the sample's page for one thing off
// (list-title-off.json).

function recorded(name: string): { status: number; headers: Record<string, string>; body: unknown } {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}

function listOf(name: string): Contribution[] {
  const list = contributionListOf(recorded(name).body);
  assert.ok(list, name);
  return list.contributions;
}

const LIST = listOf('list');
const TITLE_OFF = listOf('list-title-off');
/** The notices as chino-api passes them on: portal-api's list, available. */
const NOTICES = noticeListOf({ ...(recorded('notices').body as object), available: true }).notices;

const answered = (list: readonly Contribution[] = LIST): PagesKnown => ({ list, browserIsTab: true });

function recordedNotice(title: string): Notice {
  const n = NOTICES.find((x) => x.title === title);
  assert.ok(n, title);
  return n;
}

const SINTEL = 'Sintel, an open film';
const PIONEER = 'Pioneer One, an open show';
const IN_LIBRARY = 'Sintel is in the library';
const CONSOLE = "The sample addon's console";
const HELLO = 'The sample addon says hello';

test("19.C13: a notice's page is read as portal-api serves it: the key of a page for one thing and its values, as text", () => {
  assert.equal(NOTICES.length, 5);
  assert.deepEqual(recordedNotice(SINTEL).open, { key: 'title', with: { id: '3', kind: 'movie' } });
  assert.deepEqual(recordedNotice(PIONEER).open, { key: 'title', with: { id: '8', kind: 'series' } });
  assert.deepEqual(recordedNotice(IN_LIBRARY).open, { key: 'title', with: { id: '3', kind: 'movie' } });
  assert.equal(recordedNotice(CONSOLE).open, null);
  assert.equal(recordedNotice(HELLO).open, null);
  // chino-api before 19.C6 names no page at all.
  const { open: _gone, ...before } = notice();
  assert.equal(noticeListOf({ notices: [before] }).notices[0].open, null);
});

test("19.C13: a notice's page of no shape a card's open has is none: nothing of it reaches an address", () => {
  const values = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`v${i}`, 'x']));
  for (const [why, open] of [
    ['a number, as an app never sends one', { key: 'title', with: { id: 3, kind: 'movie' } }],
    ['nine values', { key: 'title', with: values(CONTENT_LIMITS.values + 1) }],
    ["a name of no value's shape", { key: 'title', with: { 'Bad-Name': 'x' } }],
    ['a name that steers nothing but is no name', { key: 'title', with: { '': 'x' } }],
    ['a control character', { key: 'title', with: { id: '3\n4' } }],
    ['a bidirectional mark', { key: 'title', with: { id: '‮3' } }],
    ['a value past 200 characters', { key: 'title', with: { id: 'x'.repeat(CONTENT_LIMITS.value + 1) } }],
    ['a key of no key\'s shape', { key: '../title', with: {} }],
    ['a key in capitals', { key: 'Title', with: {} }],
    ['no values at all', { key: 'title' }],
    ['values that are a list', { key: 'title', with: ['3'] }],
    ['a library title, which a notice names as its item', { item: 'demo-sintel' }],
    ['not an object', 'title'],
  ] as [string, unknown][]) {
    const [n] = noticeListOf({ notices: [{ ...notice(), open }] }).notices;
    assert.equal(n.open, null, why);
    assert.equal(noticeTarget(n, page, answered()), null, why);
  }
  // At the bounds: eight values, 200 characters each.
  const [n] = noticeListOf({ notices: [{ ...notice(), open: { key: 'title', with: { ...values(7), id: 'x'.repeat(CONTENT_LIMITS.value) } } }] }).notices;
  assert.equal(Object.keys(n.open?.with ?? {}).length, CONTENT_LIMITS.values);
});

test("19.C13: a notice that names a page opens it in the app, at the address a card of its addon opens", () => {
  for (const [title, values] of [
    [SINTEL, { id: '3', kind: 'movie' }],
    [PIONEER, { id: '8', kind: 'series' }],
  ] as const) {
    const n = recordedNotice(title);
    const t = noticeTarget(n, page, answered());
    assert.ok(t && t.kind === 'page', title);
    assert.equal(t.path, `/addon/sample/title?id=${values.id}&kind=${values.kind}`);
    // The same address as a card of the sample's that opens that page.
    assert.equal(t.path, openAddress({ key: 'title', with: { ...values } }, 'sample', LIST));
    // The page's address names the page and the notice's values, and the list shows it.
    const [path, search] = t.path.split('?');
    const route = addonPageRoute(path, search);
    assert.deepEqual(route, { addon: 'sample', key: 'title', values });
    assert.equal(route && pageLookup(LIST, route, 'answered').shows, 'page');
    // Opened in the app, by its path, never as an address of the addon's.
    assert.deepEqual(openedAt(t), { app: t.path });
    assert.equal(targetWords(t), 'open page');
  }
});

test('19.C13: its title still comes first, then the page it names, then its link', () => {
  // About a library title, naming the page too: the title's page.
  assert.deepEqual(noticeTarget(recordedNotice(IN_LIBRARY), page, answered()), { kind: 'item', path: '/i/demo-sintel' });
  assert.equal(targetWords({ kind: 'item', path: '/i/demo-sintel' }), 'Open Title');
  // A link on this server, as before.
  assert.deepEqual(noticeTarget(recordedNotice(CONSOLE), page, answered()), { kind: 'link', href: 'https://media.example.org/portal/' });
  assert.deepEqual(openedAt({ kind: 'link', href: 'https://media.example.org/portal/' }), { href: 'https://media.example.org/portal/' });
  assert.equal(targetWords({ kind: 'link', href: 'https://media.example.org/portal/' }), 'Open');
  // Neither: it only marks it read.
  assert.equal(noticeTarget(recordedNotice(HELLO), page, answered()), null);
  assert.equal(openedAt(null), null);
  // A page and a link - portal-api takes no such notice - opens the page.
  const both = { ...recordedNotice(SINTEL), link: '/portal/' };
  assert.equal(noticeTarget(both, page, answered())?.kind, 'page');
  // An item that is none leaves the page.
  assert.equal(noticeTarget({ ...recordedNotice(IN_LIBRARY), itemId: '../me' }, page, answered())?.kind, 'page');
});

test('19.C13: a notice whose page the server no longer offers the person only marks it read', () => {
  const sintel = recordedNotice(SINTEL);
  const gone: [string, PagesKnown][] = [
    // An admin switched the page off: the list read after it doesn't name it.
    ['switched off', answered(TITLE_OFF)],
    // The addon removed: the list names nothing of it.
    ['the addon removed', answered(LIST.filter((c) => c.addon !== 'sample'))],
    // A server with no addon that adds to the app, and an account with a rating cap, which is answered none.
    ['no addon, or a rating cap', answered([])],
    // A server that offers no list any more: the tab shows none (contributionsStore).
    ['no list offered', { list: [], browserIsTab: true }],
  ];
  for (const [why, pages] of gone) {
    assert.equal(noticePagePath(sintel, pages), null, why);
    assert.equal(noticeTarget(sintel, page, pages), null, why);
    // Never its link instead.
    assert.equal(noticeTarget({ ...sintel, link: '/portal/' }, page, pages), null, why);
    assert.equal(openedAt(noticeTarget(sintel, page, pages)), null, why);
  }
  // The same page switched off, as the list was recorded: the sample's other pages stay.
  assert.ok(TITLE_OFF.some((c) => c.key === 'discover') && !TITLE_OFF.some((c) => c.key === 'title'));
  // A key the list names in no slot of a page for one thing, or another addon's.
  for (const open of [
    { key: 'discover', with: {} },
    { key: 'find', with: {} },
    { key: 'nope', with: { id: '3' } },
  ]) {
    assert.equal(noticeTarget({ ...sintel, open }, page, answered()), null, open.key);
  }
  assert.equal(noticeTarget({ ...sintel, addon: 'other' }, page, answered()), null, "another addon's page of that key");
  // An addon's key of no addon key's shape names no page at all.
  for (const addon of ['', 'Sample', '../sample', 'sample/title', 'a'.repeat(64)]) {
    assert.equal(noticePagePath({ ...sintel, addon }, answered()), null, addon);
  }
});

test("19.C13: a notice opens a page for one thing alone, whatever the tab knows of the list: one naming the addon's own page opens nothing, before the list answers too", async () => {
  const sintel = recordedNotice(SINTEL);
  // Keys of the sample's own pages, with values and without: portal-api takes no such notice.
  const own = [
    { ...sintel, open: { key: 'discover', with: {} } },
    { ...sintel, open: { key: 'kept', with: { id: '3' } } },
  ];
  const bearer = `h.${Buffer.from(JSON.stringify({ sub: 'anna' })).toString('base64url')}.s`;
  const tab = (fetch: () => Promise<ListAnswer>, kept: unknown = null) => {
    const map = new Map<string, string>();
    if (kept) map.set(STORED_PREFIX + 'anna', JSON.stringify({ tag: '"kept"', list: kept }));
    return contributionsStore({
      offered: () => true,
      bearer: () => bearer,
      mayRead: (b) => b === bearer,
      browserSubject: () => 'anna',
      fetch,
      local: {
        get length() {
          return map.size;
        },
        key: (i: number) => [...map.keys()][i] ?? null,
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
        removeItem: (k: string) => void map.delete(k),
      },
    });
  };
  const never = () => new Promise<ListAnswer>(() => {});
  const cases: [string, ReturnType<typeof tab>, string, 'page' | null][] = [];
  const add = async (why: string, store: ReturnType<typeof tab>, settle: boolean, sintelOpens: 'page' | null) => {
    if (settle) await store.read();
    else void store.read();
    cases.push([why, store, store.known(), sintelOpens]);
  };
  // Still asked for, nothing kept: nothing says what the key names, so nothing opens yet.
  await add('asked for, nothing kept', tab(never), false, null);
  // Couldn't be read, nothing kept.
  await add('unreachable, nothing kept', tab(async () => Promise.reject(new Error('offline'))), true, null);
  await add('a server error, nothing kept', tab(async () => ({ status: 502 })), true, null);
  // A list kept from before names the page for one thing: it opens, the read still asked for or failed.
  await add('asked for, kept', tab(never, recorded('list').body), false, 'page');
  await add('a server error, kept', tab(async () => ({ status: 502 }), recorded('list').body), true, 'page');
  // Answered.
  await add('answered', tab(async () => ({ status: 200, tag: '"anna"', body: recorded('list').body })), true, 'page');
  assert.deepEqual(
    cases.map(([why, , known]) => [why, known]),
    [
      ['asked for, nothing kept', 'waiting'],
      ['unreachable, nothing kept', 'unreachable'],
      ['a server error, nothing kept', 'server'],
      ['asked for, kept', 'waiting'],
      ['a server error, kept', 'server'],
      ['answered', 'answered'],
    ],
  );
  for (const [why, store, , sintelOpens] of cases) {
    const pages: PagesKnown = { list: store.state().contributions, browserIsTab: store.browserIsTab() };
    assert.equal(noticeTarget(sintel, page, pages)?.kind ?? null, sintelOpens, why);
    for (const n of own) {
      // The addon's own page, though the list names it as one.
      assert.equal(noticePagePath(n, pages), null, `${why}: ${n.open.key}`);
      assert.equal(noticeTarget({ ...n, link: '/portal/' }, page, pages), null, `${why}: ${n.open.key}, never its link`);
    }
  }
  // Where the list names it, it is the page of the addon's own; once answered, the notice still opens nothing.
  assert.equal(LIST.find((c) => c.key === 'discover')?.slot, 'page');
  assert.equal(LIST.find((c) => c.key === 'kept')?.slot, 'page');
});

test("19.C13: a notice's values reach the address bounded and encoded as a card's open reaches it, and back", () => {
  const odd = { id: 'a b&c=d?e#f/g%h+i', kind: 'süß 漢字', note: '' };
  const [n] = noticeListOf({ notices: [{ ...notice(), addon: 'sample', open: { key: 'title', with: odd } }] }).notices;
  const path = noticePagePath(n, answered());
  assert.ok(path);
  assert.equal(path, openAddress({ key: 'title', with: odd }, 'sample', LIST));
  // One segment each for the addon and the page; nothing of a value outside the query.
  const [at, search] = path.split('?');
  assert.equal(at, '/addon/sample/title');
  assert.deepEqual(addonPageRoute(at, search), { addon: 'sample', key: 'title', values: odd });
  // The values in the order of their names, as a page's address has them.
  assert.deepEqual([...new URLSearchParams(search).keys()], ['id', 'kind', 'note']);
});

test("19.C13: a notice's page is looked up in the tab's account's list, and opens only while the browser's sign-in is the tab's", async () => {
  const bearer = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`;
  const map = new Map<string, string>();
  const local = {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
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
  const lookup = (store: ReturnType<typeof tab>): PagesKnown => ({
    list: store.state().contributions,
    browserIsTab: store.browserIsTab(),
  });
  // Anna's tab: her list, read after the page was switched off for her.
  const anna = tab('anna', recorded('list-title-off').body);
  await anna.read();
  const sintel = recordedNotice(SINTEL);
  assert.equal(noticeTarget(sintel, page, lookup(anna)), null, "her list doesn't name it");
  // A copy of ben's list in the browser names it: her tab never looks in it.
  map.set(STORED_PREFIX + 'ben', JSON.stringify({ tag: '"ben"', list: recorded('list').body }));
  assert.equal(noticeTarget(sintel, page, lookup(anna)), null, "ben's copy is not hers");
  // Her own list naming it opens it, while the browser's sign-in is hers.
  const annaToo = tab('anna', recorded('list').body);
  await annaToo.read();
  assert.equal(annaToo.browserIsTab(), true);
  assert.equal(noticeTarget(sintel, page, lookup(annaToo))?.kind, 'page');
  // Ben signs in in another tab: a page loaded in hers would be his, so her notice only marks it read.
  browser = 'ben';
  assert.equal(annaToo.browserIsTab(), false);
  assert.equal(noticeTarget(sintel, page, lookup(annaToo)), null);
  // Signed out in another tab: the same.
  browser = '';
  assert.equal(noticeTarget(sintel, page, lookup(annaToo)), null);
  // Her title and her link still lead where they did: the bell's own rule, as before.
  assert.equal(noticeTarget(recordedNotice(IN_LIBRARY), page, lookup(annaToo))?.kind, 'item');
});

test('19.C13: the words', () => {
  assert.equal(OPEN_PAGE, 'open page');
  assert.equal(targetWords({ kind: 'page', path: '/addon/sample/title?id=3&kind=movie' }), OPEN_PAGE);
});
