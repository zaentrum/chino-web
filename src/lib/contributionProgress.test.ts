// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PROGRESS_LIMITS,
  READ_AGAIN_MOVING_MS,
  READ_AGAIN_WAITING_MS,
  focusOnRead,
  leftText,
  progressLook,
  progressOf,
  readAgainIn,
  readsAgain,
  spokenProgress,
  thingsOf,
  toldOnRead,
  valueLine,
  type Progress,
  type Timers,
  type WithProgress,
} from './contributionProgress.ts';
import { contentOf, type Content, type ListItem } from './contributionContent.ts';
import { contributionListOf, findContribution, type Contribution } from './contributions.ts';
import { followRows, type FollowedRows } from './contributionActions.ts';

// A progress in what an addon adds (docs/chino, addons in the apps, 19.C21:
// 19.6, 19.8, 19.12, 19.13), against what portal-api answered with the
// sample addon of zaentrum/sample-addon#11 installed (harness/recorded/,
// kept-progress*.json and title-progress-*.json), on a clock moved by hand.

function recorded(name: string): { body: unknown } {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}
const LIST = contributionListOf(recorded('list').body)!;
const contribution = (key: string): Contribution => findContribution(LIST.contributions, 'sample', key)!;
const KEPT = contribution('kept');
const TITLE = contribution('title');

function rows(name: string): ListItem[] {
  const c = contentOf(recorded(name).body, KEPT);
  assert.ok(c && c.template === 'list', name);
  return c.template === 'list' ? c.items : [];
}
function page(name: string): Content {
  const c = contentOf(recorded(name).body, TITLE);
  assert.ok(c && c.template === 'detail', name);
  return c!;
}
const row = (items: ListItem[], title: string) => items.find((i) => i.title === title)!;
const followedRows = (before: FollowedRows | null, c: Content) => followRows(before, c.template === 'list' ? c.items : []);
/** The things of a content, their keys followed from the content `before`. */
const things = (c: Content, before: Content | null = null) =>
  thingsOf(c, () => [...followedRows(before && followedRows(null, before), c).keys]);

const EN = 'en';
const base: Progress = { state: 'active', share: null, done: null, total: null, episodes: null, speed: null, left: null, text: '', failed: null, lastReport: '' };
const p = (over: Partial<Progress>): Progress => ({ ...base, ...over });

/** A clock moved by hand: timers run when it passes their time, never by waiting. */
function handClock() {
  let now = 0;
  let next = 1;
  const due = new Map<number, { at: number; run: () => void }>();
  const timers: Timers = {
    setTimeout(run, ms) {
      const id = next++;
      due.set(id, { at: now + ms, run });
      return id;
    },
    clearTimeout(id) {
      due.delete(id as number);
    },
  };
  const move = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const first = [...due.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!first) break;
      due.delete(first[0]);
      now = first[1].at;
      first[1].run();
    }
    now = until;
  };
  return { timers, move, pending: () => due.size };
}

// ─── what portal-api gives ───────────────────────────────────────────────────

test("19.C21: every progress the sample plays is read whole from portal-api's answers, on the list's rows and on the page", () => {
  const items = rows('kept-progress');
  const sintel = row(items, 'Sintel').progress!;
  assert.equal(sintel.state, 'active');
  assert.equal(sintel.total, 2_200_000_000);
  assert.equal(sintel.speed, 12_000_000);
  assert.ok(sintel.share !== null && sintel.done !== null && sintel.left !== null);
  assert.deepEqual(row(items, 'Big Buck Bunny').progress && [row(items, 'Big Buck Bunny').progress!.share, row(items, 'Big Buck Bunny').progress!.total], [null, null]);
  assert.deepEqual(row(items, 'Elephants Dream').progress, p({ state: 'waiting', share: 62, done: 992_000_000, total: 1_600_000_000, text: 'waiting for a source' }));
  assert.deepEqual(row(items, 'Tears of Steel').progress, p({ state: 'failed', share: 38, done: 798_000_000, total: 2_100_000_000, text: 'the copy broke off' }));
  assert.deepEqual(row(items, 'Pioneer One').progress, p({ share: 50, episodes: { done: 3, of: 6 } }));
  // Nothing on its way: no progress, and the status says so.
  assert.equal(row(items, 'Spring').progress, null);
  assert.deepEqual(row(items, 'Spring').status, { text: 'kept', state: 'success' });

  const d = page('title-progress-dream');
  assert.ok(d.template === 'detail');
  if (d.template === 'detail') assert.equal(d.detail.progress?.state, 'waiting');
  const ready = page('title-progress-sintel-ready');
  if (ready.template === 'detail') assert.equal(ready.detail.progress, null);
  // A card, a row of cards, a fact: no progress anywhere else.
  assert.equal(things(contentOf(recorded('discover').body, contribution('discover'))!).length, 0);
});

test('19.C21: a value out of its range, of the wrong kind or missing is left out, never guessed', () => {
  assert.equal(progressOf(null), null);
  assert.equal(progressOf({ state: 'active' }), null, 'nothing to draw');
  assert.equal(progressOf({ state: 'active', share: '62' }), null, 'a text is no number');
  for (const share of [-1, 100.5, Infinity, Number.NaN, true]) assert.equal(progressOf({ share, speed: 1 })!.share, null, String(share));
  assert.equal(progressOf({ share: 100 })!.share, 100);
  assert.equal(progressOf({ share: 0 })!.share, 0);
  assert.equal(progressOf({ left: PROGRESS_LIMITS.left + 1, share: 1 })!.left, null);
  assert.equal(progressOf({ left: PROGRESS_LIMITS.left, share: 1 })!.left, PROGRESS_LIMITS.left);
  // Bytes done more than in all leave out the size.
  assert.deepEqual([progressOf({ share: 5, done: 3, total: 2 })!.done, progressOf({ share: 5, done: 3, total: 2 })!.total], [null, null]);
  // Episodes take the size's place where both of theirs are given; past 9,999 or half given, none.
  assert.deepEqual(progressOf({ done: 1, total: 2, episodes: { done: 3, of: 8 } }), p({ episodes: { done: 3, of: 8 } }));
  assert.deepEqual(progressOf({ done: 1, total: 2, episodes: { done: 3 } }), p({ done: 1, total: 2 }));
  assert.equal(progressOf({ share: 1, episodes: { done: 3, of: 10_000 } })!.episodes, null);
  // More episodes done than in all are passed on as given.
  assert.deepEqual(progressOf({ episodes: { done: 9, of: 8 } })!.episodes, { done: 9, of: 8 });
  // A state it doesn't know is active; the text is plain and cut at 40.
  assert.equal(progressOf({ state: 'paused', share: 3 })!.state, 'active');
  assert.equal(Array.from(progressOf({ share: 3, text: 'x'.repeat(60) })!.text).length, 40);
});

// ─── the value line ──────────────────────────────────────────────────────────

test("19.C21: the value line is written by the app in the person's language, its parts in their order, joined by ' · '", () => {
  const moving = p({ share: 62, done: 1_400_000_000, total: 2_200_000_000, speed: 12_000_000, left: 240 });
  assert.equal(valueLine(moving, EN), '62% · 1.4 of 2.2 GB · 12 MB/s · about 4 minutes left');
  // German writes a (no-break) space before the sign and the unit, and a comma for the point.
  assert.equal(valueLine(moving, 'de').replace(new RegExp('[' + String.fromCharCode(0xa0, 0x202f) + ']', 'g'), ' '), '62 % · 1,4 of 2,2 GB · 12 MB/s · about 4 minutes left');
  assert.equal(valueLine(p({ share: 67, episodes: { done: 2, of: 3 }, speed: 9_000_000, left: 120 }), EN), '67% · 2 of 3 episodes · 9 MB/s · about 2 minutes left');
  assert.equal(valueLine(p({ share: 37.5, episodes: { done: 3, of: 8 } }), EN), '38% · 3 of 8 episodes');
  // The bytes done with as many digits as the whole.
  assert.equal(valueLine(p({ done: 992_000_000, total: 1_600_000_000 }), EN), '1.0 of 1.6 GB');
  assert.equal(valueLine(p({ done: 3_400_000_000, total: 15_000_000_000 }), EN), '3 of 15 GB');
  assert.equal(valueLine(p({ done: 0, total: 2_200_000_000 }), EN), '0.0 of 2.2 GB');
  // Its share isn't known: the bytes done alone.
  assert.equal(valueLine(p({ done: 1_400_000_000, speed: 12_000_000 }), EN), '1.4 GB · 12 MB/s');
  // Never 100% before it is done.
  assert.equal(valueLine(p({ share: 99.7 }), EN), '99%');
  assert.equal(valueLine(p({ share: 100 }), EN), '100%');
});

/** With the no-break spaces Intl writes as plain ones. */
const plain = (s: string) => s.replace(new RegExp('[' + String.fromCharCode(0xa0, 0x202f) + ']', 'g'), ' ');

test('19.C21: below a kilobyte, bytes are written with their symbol, as the units above them are', () => {
  assert.equal(valueLine(p({ done: 0, total: 0 }), EN), '0 of 0 B');
  assert.equal(valueLine(p({ done: 256, total: 512 }), EN), '256 of 512 B');
  assert.equal(valueLine(p({ done: 1, speed: 1 }), EN), '1 B · 1 B/s');
  assert.equal(plain(valueLine(p({ done: 1, speed: 512 }), 'de')), '1 B · 512 B/s');
  assert.equal(plain(valueLine(p({ done: 256, total: 512 }), 'fr')), '256 of 512 o');
});

test('19.C21: a number that rounds to a thousand is written in the next unit', () => {
  assert.equal(valueLine(p({ done: 500_000_000, total: 999_999_999 }), EN), '0.5 of 1.0 GB');
  assert.equal(valueLine(p({ done: 999_600_000 }), EN), '1 GB');
  assert.equal(valueLine(p({ done: 999_400_000 }), EN), '999 MB');
  assert.equal(valueLine(p({ done: 1, speed: 999_999 }), EN), '1 B · 1 MB/s');
  assert.equal(valueLine(p({ done: 999.6 }), EN), '1 kB');
  // The whole shows as many digits as the part needs.
  assert.equal(valueLine(p({ done: 1_400_000_000, total: 2_000_000_000 }), EN), '1.4 of 2.0 GB');
  assert.equal(valueLine(p({ done: 1_000_000_000, total: 2_000_000_000 }), EN), '1 of 2 GB');
});

test('19.C21: episodes of none are none, so the size shows where the answer has one', () => {
  assert.equal(progressOf({ episodes: { done: 0, of: 0 } }), null);
  assert.deepEqual(progressOf({ done: 1, total: 2, episodes: { done: 0, of: 0 } }), p({ done: 1, total: 2 }));
  assert.deepEqual(progressOf({ episodes: { done: 0, of: 1 } })!.episodes, { done: 0, of: 1 });
});

test('19.C21: a speed of 0, and a speed and a time left while nothing moves, are left out', () => {
  const stalled = p({ state: 'waiting', share: 62, done: 1_400_000_000, total: 2_200_000_000, speed: 1, left: 60, text: 'waiting for a source' });
  assert.equal(valueLine(stalled, EN), '62% · 1.4 of 2.2 GB · waiting for a source');
  assert.equal(valueLine({ ...stalled, state: 'failed', text: 'the copy broke off' }, EN), '62% · 1.4 of 2.2 GB · the copy broke off');
  assert.equal(valueLine(p({ share: 10, speed: 0, left: 600 }), EN), '10%');
  assert.equal(valueLine(p({ share: 10, left: 600 }), EN), '10% · about 10 minutes left', 'a time left without a speed');
});

test('19.C21: the time left, as people say it', () => {
  assert.equal(leftText(0, EN), 'less than a minute left');
  assert.equal(leftText(59, EN), 'less than a minute left');
  assert.equal(leftText(60, EN), 'about 1 minute left');
  assert.equal(leftText(240, EN), 'about 4 minutes left');
  assert.equal(leftText(3570, EN), 'about 1 hour left');
  assert.equal(leftText(3 * 3600, EN), 'about 3 hours left');
  assert.equal(leftText(PROGRESS_LIMITS.left, EN), 'about 30 days left');
});

test('19.C21: the bar at its share in its state, else the small loader while on its way, else the value line alone', () => {
  assert.deepEqual(progressLook(p({ share: 62 })), { bar: true, state: 'active', share: 62 });
  assert.deepEqual(progressLook(p({ state: 'waiting', share: 62 })), { bar: true, state: 'waiting', share: 62 });
  assert.deepEqual(progressLook(p({ state: 'failed', share: 38 })), { bar: true, state: 'failed', share: 38 });
  assert.deepEqual(progressLook(p({ done: 5 })), { bar: false, loader: true });
  assert.deepEqual(progressLook(p({ state: 'waiting', done: 5 })), { bar: false, loader: false });
  assert.deepEqual(progressLook(p({ state: 'failed', done: 5 })), { bar: false, loader: false });
});

test('19.C21: a screen reader hears the title, then the value: not the speed nor the time left', () => {
  const moving = p({ share: 62, done: 1_400_000_000, total: 2_200_000_000, speed: 12_000_000, left: 240 });
  assert.equal(spokenProgress('Sintel', moving, EN), 'Sintel, 62%, 1.4 of 2.2 GB');
  assert.equal(spokenProgress('Elephants Dream', p({ state: 'waiting', share: 62, text: 'waiting for a source' }), EN), 'Elephants Dream, 62%, waiting for a source');
});

// ─── reading again ───────────────────────────────────────────────────────────

test('19.C21: the pace: 5 seconds while one moves, 30 while all wait, never once none is on its way or all failed', () => {
  const at = (name: string) => readAgainIn(things(contentOf(recorded(name).body, name.startsWith('kept') ? KEPT : TITLE)!));
  assert.equal(at('kept-progress'), READ_AGAIN_MOVING_MS);
  assert.equal(at('kept-progress-sintel-ready'), READ_AGAIN_MOVING_MS);
  assert.equal(at('kept-progress-waiting'), READ_AGAIN_WAITING_MS, 'only Elephants Dream waits, Tears of Steel failed');
  assert.equal(at('title-progress-sintel'), READ_AGAIN_MOVING_MS);
  assert.equal(at('title-progress-dream'), READ_AGAIN_WAITING_MS);
  assert.equal(at('title-progress-tears'), null, 'failed: read no more for it');
  assert.equal(at('title-progress-sintel-ready'), null);
  assert.equal(at('kept'), null);
  assert.equal(at('title-sintel'), null);
});

test('19.C21: a page reads again at its pace, from the end of each read, never while hidden, at once when seen again', () => {
  const clock = handClock();
  let reads = 0;
  let open: (() => void) | null = null;
  const page = readsAgain(clock.timers, (settled) => {
    reads++;
    open = settled;
  }, true);
  const moving = things(page_('title-progress-sintel'));
  page.shown(moving);
  clock.move(4_999);
  assert.equal(reads, 0);
  clock.move(1);
  assert.equal(reads, 1);
  // The next is timed from the end of the one before, and one goes at a time.
  clock.move(20_000);
  assert.equal(reads, 1);
  open!();
  clock.move(5_000);
  assert.equal(reads, 2);
  open!();
  // Hidden: nothing is read, however long.
  page.seen(false);
  clock.move(600_000);
  assert.equal(reads, 2);
  assert.equal(clock.pending(), 0);
  // Seen again: at once.
  page.seen(true);
  assert.equal(reads, 3);
  open!();
  // All of them wait: every 30 seconds.
  page.shown(things(page_('title-progress-dream')));
  clock.move(29_999);
  assert.equal(reads, 3);
  clock.move(1);
  assert.equal(reads, 4);
  open!();
  // Nothing on its way any more: no more reads, and none when seen again.
  page.shown(things(page_('title-progress-sintel-ready')));
  clock.move(600_000);
  page.seen(false);
  page.seen(true);
  assert.equal(reads, 4);
  assert.equal(clock.pending(), 0);
  // The page went: nothing more.
  page.shown(moving);
  page.stop();
  clock.move(60_000);
  assert.equal(reads, 4);
});

function page_(name: string): Content {
  return page(name);
}

test('19.C21: a page hidden when it opens reads nothing until it is seen', () => {
  const clock = handClock();
  let reads = 0;
  const page = readsAgain(clock.timers, () => reads++, false);
  page.shown(things(page_('title-progress-sintel')));
  clock.move(60_000);
  assert.equal(reads, 0);
  page.seen(true);
  assert.equal(reads, 1);
});

// ─── told, and the focus ─────────────────────────────────────────────────────

test('19.C21: a screen reader is told a changed step and the end of a progress, once - never a number that moved', () => {
  const content = (name: string) => contentOf(recorded(name).body, KEPT)!;
  const told = (a: string, b: string) => toldOnRead(things(content(a)), things(content(b), content(a)), EN);
  assert.deepEqual(told('kept-progress', 'kept-progress-moving'), [], 'numbers moved');
  assert.deepEqual(told('kept-progress-moving', 'kept-progress-sintel-ready'), ['Sintel, kept']);
  assert.deepEqual(told('kept-progress-sintel-ready', 'kept-progress-sintel-ready'), [], 'once');
  // The end, failed, told with the status.
  const before = [{ key: 'a', title: 'Sintel', status: { text: 'on its way' }, progress: p({ share: 40 }) }];
  const failed = [{ key: 'a', title: 'Sintel', status: { text: 'failed' }, progress: p({ state: 'failed', share: 40, text: 'the source went away' }) }];
  assert.deepEqual(toldOnRead(before, failed, EN), ['Sintel, failed']);
  // Without a status, a failure is told with its value.
  assert.deepEqual(toldOnRead([{ ...before[0], status: null }], [{ ...failed[0], status: null }], EN), ['Sintel, 40%, the source went away']);
  // A row that came or left is told nothing.
  assert.deepEqual(toldOnRead([], failed, EN), []);
});

test('19.C21: a read keeps the focus on its row; where the row left, on the row now in its place', () => {
  assert.deepEqual(focusOnRead(null, 0, ['a', 'b']), { to: 'stay' });
  assert.deepEqual(focusOnRead('b', 1, ['a', 'b', 'c']), { to: 'stay' });
  assert.deepEqual(focusOnRead('b', 1, ['a', 'c']), { to: 'row', index: 1 });
  assert.deepEqual(focusOnRead('c', 2, ['a', 'b']), { to: 'row', index: 1 });
  assert.deepEqual(focusOnRead('a', 0, []), { to: 'heading' });
  // The rows keep their keys from one read to the next, so their focus, menus and place stay.
  const first = contentOf(recorded('kept-progress').body, KEPT)!;
  const a = things(first).map((t) => t.key);
  const b = things(contentOf(recorded('kept-progress-waiting').body, KEPT)!, first).map((t) => t.key);
  assert.deepEqual(new Set(a), new Set(b));
});
