// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drawsSomething, factSpoken, moreFact, progressFacts, progressOf, spokenProgress, spokenValue, valueLine, type Ago } from './contributionProgress.ts';
import { agoText, contentOf, type ListItem } from './contributionContent.ts';
import { contributionListOf, findContribution } from './contributions.ts';

// A progress's failed count and last report, and a list row's "more": each
// read where given, each shown as a fact of its own (zaentrum/chino-web#54),
// against the answers in harness/recorded/facts-*.json.

const EN = 'en';
const NOW = Date.parse('2026-12-15T14:00:00Z');
const ago: Ago = (time) => agoText(time, NOW, EN);

function recorded(name: string): { body: unknown } {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}
const LIST = contributionListOf(recorded('list').body)!;
const KEPT = findContribution(LIST.contributions, 'sample', 'kept')!;
const TITLE = findContribution(LIST.contributions, 'sample', 'title')!;

function rows(name: string): ListItem[] {
  const c = contentOf(recorded(name).body, KEPT);
  assert.ok(c && c.template === 'list', name);
  return c.template === 'list' ? c.items : [];
}
const row = (items: ListItem[], title: string) => items.find((i) => i.title === title)!;

// ─── the readers ─────────────────────────────────────────────────────────────

test('failed: a whole number from 0 on is read, 0 kept as 0; anything else is left out', () => {
  const failed = (v: unknown) => progressOf({ share: 10, failed: v })!.failed;
  assert.equal(failed(1), 1);
  assert.equal(failed(12), 12);
  assert.equal(failed(0), 0);
  assert.equal(failed(undefined), null);
  assert.equal(failed(null), null);
  assert.equal(failed('1'), null);
  assert.equal(failed(true), null);
  assert.equal(failed(1.5), null);
  assert.equal(failed(-1), null);
  assert.equal(failed(Number.NaN), null);
  assert.equal(failed(Number.POSITIVE_INFINITY), null);
});

test('lastReport: a valid RFC 3339 time is read; anything else is left out', () => {
  const last = (v: unknown) => progressOf({ share: 10, lastReport: v })!.lastReport;
  assert.equal(last('2026-12-15T13:38:52Z'), '2026-12-15T13:38:52Z');
  assert.equal(last(undefined), '');
  assert.equal(last(''), '');
  assert.equal(last('yesterday'), '');
  assert.equal(last('2026-13-45T99:99:99Z'), '');
  assert.equal(last('2026-12-15'), '');
  assert.equal(last(1_765_800_000), '');
  assert.equal(last({}), '');
});

test('a progress with neither value reads as it did, and neither makes a progress by itself', () => {
  assert.deepEqual(progressOf({ share: 62, text: 'x' }), {
    state: 'active', share: 62, done: null, total: null, episodes: null, speed: null, left: null, text: 'x', failed: null, lastReport: '',
  });
  assert.equal(progressOf({ failed: 2, lastReport: '2026-12-15T13:38:52Z' }), null);
});

test("a row's more: a whole number from 0 on is read, 0 kept; absent or anything else is left out", () => {
  const more = (v: unknown) => {
    const c = contentOf({ addon: 'sample', key: 'kept', template: 'list', items: [{ title: 'Example', more: v }] }, KEPT);
    return c && c.template === 'list' ? c.items[0].more : 'no content';
  };
  assert.equal(more(3), 3);
  assert.equal(more(0), 0);
  assert.equal(more(undefined), null);
  assert.equal(more(null), null);
  assert.equal(more('3'), null);
  assert.equal(more(2.5), null);
  assert.equal(more(-1), null);
});

test("the recorded rows: an admin's have more (3, 0, 2, 0); a person's have none", () => {
  const admin = rows('facts-admin-list');
  assert.deepEqual(admin.map((i) => [i.title, i.more]), [
    ['Example Series', 3],
    ['Example Film', 0],
    ['Another Example Series', 2],
    ['Example Short', 0],
  ]);
  assert.equal(row(admin, 'Example Series').note, 'Ada Example, Bo Sample');
  const person = rows('facts-person-list');
  assert.deepEqual(person.map((i) => i.more), [null, null, null, null]);
  assert.deepEqual(person.map((i) => i.note), ['', '', '', '']);
});

test('the recorded rows: failed and last report where the answer has them, nowhere else', () => {
  const admin = rows('facts-admin-list');
  assert.equal(row(admin, 'Example Series').progress!.failed, 1);
  assert.equal(row(admin, 'Example Series').progress!.lastReport, '');
  assert.equal(row(admin, 'Example Film').progress!.failed, null);
  assert.equal(row(admin, 'Example Film').progress!.lastReport, '2026-12-15T13:38:52Z');
  assert.equal(row(admin, 'Another Example Series').progress!.failed, 0);
  assert.equal(row(admin, 'Example Short').progress, null);
  for (const name of ['facts-all-title-no-report', 'facts-all-title-some-failed']) {
    const c = contentOf(recorded(name).body, TITLE);
    assert.ok(c && c.template === 'detail', name);
  }
});

// ─── the facts, per term ─────────────────────────────────────────────────────

const LAST = '2026-12-15T13:38:52Z';
const TERMS = ['stalled', 'queued', 'no report', 'some failed', 'retrying', 'not retried'] as const;

for (const term of TERMS) {
  test(`the term "${term}": shown as before without the facts; with them, each a fact of its own`, () => {
    const without = progressOf({ share: 37, state: 'waiting', text: term })!;
    assert.equal(valueLine(without, EN), `37% · ${term}`);
    assert.deepEqual(progressFacts(without, EN, ago), []);
    assert.equal(spokenValue(without, EN, ago), `37%, ${term}`);

    const withBoth = progressOf({ share: 37, state: 'waiting', text: term, failed: 1, lastReport: LAST })!;
    // The value line is the same: the facts are not joined into it.
    assert.equal(valueLine(withBoth, EN), `37% · ${term}`);
    assert.deepEqual(progressFacts(withBoth, EN, ago), [
      { label: 'failed', value: '1' },
      { label: 'last report', value: '21m', time: LAST },
    ]);
    assert.equal(spokenValue(withBoth, EN, ago), `37%, ${term}, failed: 1, last report: 21m`);
    assert.equal(spokenProgress('Example', withBoth, EN, ago), `Example, 37%, ${term}, failed: 1, last report: 21m`);
  });
}

test('failed 0 shows as 0, a last report alone and a failed count alone each stand by themselves', () => {
  const zero = progressOf({ episodes: { done: 5, of: 12 }, share: 42, state: 'active', failed: 0 })!;
  assert.deepEqual(progressFacts(zero, EN, ago), [{ label: 'failed', value: '0' }]);
  assert.equal(valueLine(zero, EN), '42% · 5 of 12 episodes');
  assert.equal(spokenValue(zero, EN, ago), '42%, 5 of 12 episodes, failed: 0');
  const last = progressOf({ share: 62, state: 'waiting', text: 'no report', lastReport: LAST })!;
  assert.deepEqual(progressFacts(last, EN, ago), [{ label: 'last report', value: '21m', time: LAST }]);
});

test('a movie has no failed count and a title that reports has no last report: none is made up', () => {
  const movie = progressOf({ done: 1_364_000_000, total: 2_200_000_000, share: 62, state: 'active' })!;
  assert.deepEqual(progressFacts(movie, EN, ago), []);
});

test('the time since is written as the app writes one: minutes, hours, days, then the day', () => {
  const at = (t: string) => progressFacts(progressOf({ share: 1, lastReport: t })!, EN, ago)[0]?.value;
  assert.equal(at('2026-12-15T13:59:40Z'), 'now');
  assert.equal(at('2026-12-15T13:38:52Z'), '21m');
  assert.equal(at('2026-12-15T09:00:00Z'), '5h');
  assert.equal(at('2026-12-13T09:00:00Z'), '2d');
  assert.equal(at('2026-12-01T09:00:00Z'), agoText('2026-12-01T09:00:00Z', NOW, EN));
  // Without a way to say it, the last report is left out.
  assert.deepEqual(progressFacts(progressOf({ share: 1, lastReport: LAST })!, EN), []);
});

test('each fact is spoken once: the value line says none of them', () => {
  const p = progressOf({ share: 37, state: 'active', text: 'some failed', failed: 1, lastReport: LAST })!;
  const line = valueLine(p, EN);
  assert.ok(!line.includes('failed 1') && !line.includes('last report') && !line.includes('21m'));
  assert.equal(spokenValue(p, EN, ago).split('failed: 1').length, 2);
  assert.equal(spokenValue(p, EN, ago).split('last report: 21m').length, 2);
});

test('the same recorded answers without the values read as they did (E)', () => {
  const kept = rows('kept-progress');
  for (const item of kept) {
    if (!item.progress) continue;
    assert.equal(item.progress.failed, null, item.title);
    assert.equal(item.progress.lastReport, '', item.title);
    assert.equal(item.more, null, item.title);
    assert.deepEqual(progressFacts(item.progress, EN, ago), [], item.title);
  }
});

test('a progress that draws nothing says none of its facts: what is not shown is not read out', () => {
  const silent = progressOf({ state: 'waiting', left: 120, failed: 4, lastReport: LAST })!;
  assert.equal(drawsSomething(silent, EN), false);
  assert.equal(spokenValue(silent, EN, ago), '');
  assert.equal(spokenProgress('Example', silent, EN, ago), 'Example');
  // With a text, a share, or on its way, it draws and its facts are spoken.
  assert.equal(spokenValue(progressOf({ state: 'waiting', text: 'queued', failed: 4 })!, EN, ago), 'queued, failed: 4');
  assert.equal(spokenValue(progressOf({ state: 'waiting', share: 5, failed: 4 })!, EN, ago), '5%, failed: 4');
  assert.equal(spokenValue(progressOf({ state: 'active', left: 120, failed: 4 })!, EN, ago), 'failed: 4');
});

test("a row's more as a fact: label and value text; 0 kept; absent gives none; spoken as \"more: 3\"", () => {
  assert.deepEqual(moreFact(3, EN), { label: 'more', value: '3' });
  assert.deepEqual(moreFact(0, EN), { label: 'more', value: '0' });
  assert.deepEqual(moreFact(9_999, EN), { label: 'more', value: '9,999' });
  assert.equal(moreFact(null, EN), null);
  assert.deepEqual(moreFact(3, 'not a locale!'), { label: 'more', value: '3' });
  assert.equal(factSpoken(moreFact(3, EN)!), 'more: 3');
  assert.equal(factSpoken({ label: 'failed', value: '1' }), 'failed: 1');
});

test('lastReport: a zone is needed and the day must exist', () => {
  const last = (v: unknown) => progressOf({ share: 10, lastReport: v })!.lastReport;
  assert.equal(last('2026-12-15T13:38'), '');
  assert.equal(last('2026-12-15T13:38:52'), '');
  assert.equal(last('2026-02-30T10:00:00Z'), '');
  assert.equal(last('2026-12-01T10:00:00Z'), '2026-12-01T10:00:00Z');
  assert.equal(last('2026-12-01T10:00:00+01:00'), '2026-12-01T10:00:00+01:00');
  assert.equal(last('2026-12-01T10:00:00.250Z'), '2026-12-01T10:00:00.250Z');
});

// ─── the limit of a count ────────────────────────────────────────────────────

test('failed: 9,999 is kept, 10,000 is left out', () => {
  const failed = (v: unknown) => progressOf({ share: 10, failed: v })!.failed;
  assert.equal(failed(9_999), 9_999);
  assert.equal(failed(10_000), null);
});

test("a row's more: 9,999 is kept, 10,000 is left out", () => {
  const more = (v: unknown) => {
    const c = contentOf({ addon: 'sample', key: 'kept', template: 'list', items: [{ title: 'Example', more: v }] }, KEPT);
    return c && c.template === 'list' ? c.items[0].more : 'no content';
  };
  assert.equal(more(9_999), 9_999);
  assert.equal(more(10_000), null);
});
