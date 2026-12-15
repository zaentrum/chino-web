import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOME_ROWS } from './chromeWords.ts';
import { featuresFrom } from './runtimeConfig.ts';
import {
  HOME_ROWS_PREFIX,
  HOME_ROW_CHOICES,
  HOME_GROUP_LINE,
  HOME_SWITCHED_OFF,
  homeSwitchedOff,
  patchBody,
  HOME_ROWS_GROUP,
  homeRows,
  rowShown,
  settingsHidden,
  storedHidden,
  type HomeRowsParts,
} from './homeRows.ts';

// The rows of home that are switched off (docs/chino, home 4.C26, settings 16.C28).

function bearer(sub: string): string {
  return `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`;
}

class Local {
  map = new Map<string, string>();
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

/** A tab of one account whose server keeps `kept`; `fail` makes a save fail. */
function setup(kept: string[] = [], over: Partial<HomeRowsParts> = {}) {
  const local = new Local();
  const saved: { id: string; show: boolean }[] = [];
  let fail = false;
  const parts: HomeRowsParts = {
    bearer: () => bearer('parent'),
    offered: () => true,
    mayWrite: () => true,
    read: async () => kept,
    save: async (_b, id, show) => {
      if (fail) throw new Error('no');
      saved.push({ id, show });
      const next = show ? kept.filter((h) => h !== id) : [...kept, id];
      kept = HOME_ROW_CHOICES.map((c) => c.id as string).filter((r) => next.includes(r));
      return kept;
    },
    local,
    ...over,
  };
  return { store: homeRows(parts), local, saved, failNext: () => (fail = true) };
}

test('16.C28: settings offer a switch for each of the five rows, named as the row is, under one line for the group home', () => {
  assert.equal(HOME_ROWS_GROUP, 'home');
  assert.equal(HOME_GROUP_LINE, 'Choose which rows home shows. Your choice goes with your account, to every device you sign in on.');
  assert.deepEqual(
    HOME_ROW_CHOICES.map((c) => c.label),
    ['continue watching', 'next up', 'recently added movies', 'recently added shows', 'top rated'],
  );
  assert.deepEqual(
    HOME_ROW_CHOICES.map((c) => c.label),
    Object.values(HOME_ROWS),
  );
  assert.deepEqual(
    HOME_ROW_CHOICES.map((c) => c.id),
    ['continue-watching', 'next-up', 'recently-added-movies', 'recently-added-shows', 'top-rated'],
  );
});

test('16.C28: all five rows are on at first, and the server\'s list of rows switched off is what is read', async () => {
  const { store } = setup(['next-up']);
  assert.deepEqual(store.state().hidden, []);
  await store.read();
  assert.deepEqual(store.state().hidden, ['next-up']);
  assert.deepEqual(settingsHidden({ home_rows_hidden: [] }), []);
  // An answer without the list is no answer; an id of no row is left out.
  assert.throws(() => settingsHidden({ watchlist_by_kind: true }), SyntaxError);
  assert.deepEqual(settingsHidden({ home_rows_hidden: ['top-rated', 'nonsense'] }), ['top-rated']);
});

test('16.C28: a switch sends only the row it changed, as add or remove, and the saved list is what the switches and home show', async () => {
  assert.deepEqual(patchBody('next-up', false), { home_rows_hidden: { add: ['next-up'], remove: [] } });
  assert.deepEqual(patchBody('top-rated', true), { home_rows_hidden: { add: [], remove: ['top-rated'] } });
  const { store, saved, local } = setup();
  await store.press('top-rated', false);
  await store.press('continue-watching', false);
  assert.deepEqual(saved, [{ id: 'top-rated', show: false }, { id: 'continue-watching', show: false }]);
  assert.deepEqual(store.state().hidden, ['continue-watching', 'top-rated']);
  assert.deepEqual(storedHidden(local, 'parent'), ['continue-watching', 'top-rated']);
  await store.press('top-rated', true);
  assert.deepEqual(saved.at(-1), { id: 'top-rated', show: true });
  assert.deepEqual(store.state().hidden, ['continue-watching']);
});

test('16.C28: a switch changes at once, a quick second change waits for the first, one request at a time, in order', async () => {
  const gates: ((v: string[]) => void)[] = [];
  const out: string[] = [];
  const { store } = setup([], {
    save: (_b, id, show) => {
      out.push(`${show ? 'remove' : 'add'} ${id}`);
      return new Promise<string[]>((r) => gates.push(r));
    },
  });
  const first = store.press('next-up', false);
  assert.deepEqual(store.state().hidden, ['next-up']);
  const second = store.press('top-rated', false);
  // Both show at once; only the first is out.
  assert.deepEqual(store.state().hidden, ['next-up', 'top-rated']);
  assert.equal(store.state().saving, true);
  assert.deepEqual(out, ['add next-up']);
  gates[0](['next-up']);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(out, ['add next-up', 'add top-rated']);
  assert.deepEqual(store.state().hidden, ['next-up', 'top-rated']);
  gates[1](['next-up', 'top-rated']);
  await Promise.all([first, second]);
  assert.equal(store.state().saving, false);
  assert.deepEqual(store.state().hidden, ['next-up', 'top-rated']);
});

test('16.C28: a save that failed puts the switches and home back to the last saved choice, drops what waited, and says so until a switch is used again', async () => {
  const gates: { ok(v: string[]): void; no(e: unknown): void }[] = [];
  const { store } = setup([], {
    save: () => new Promise<string[]>((ok, no) => gates.push({ ok, no })),
  });
  const first = store.press('next-up', false);
  const second = store.press('top-rated', false);
  assert.deepEqual(store.state().hidden, ['next-up', 'top-rated']);
  gates[0].no(new Error('no'));
  await Promise.all([first, second]);
  assert.deepEqual(store.state().hidden, []);
  assert.equal(gates.length, 1);
  assert.ok(store.state().saveFailed);
  void store.press('top-rated', false);
  assert.equal(store.state().saveFailed, null);
});

test('16.C28: the choice as last known is drawn at once from the browser\'s copy, and is forgotten at a sign-out', () => {
  const { store, local } = setup();
  local.setItem(HOME_ROWS_PREFIX + 'parent', JSON.stringify(['next-up']));
  assert.deepEqual(store.state().hidden, ['next-up']);
  store.forget('parent');
  assert.equal(local.getItem(HOME_ROWS_PREFIX + 'parent'), null);
  assert.deepEqual(store.state().hidden, []);
});

test("4.C26: a row switched off is left out of home, the others stay, and home follows a switch as soon as it is pressed", async () => {
  const { store } = setup();
  const seen: string[][] = [];
  store.subscribe(() => seen.push(
    HOME_ROW_CHOICES.filter((c) => rowShown(store.state().hidden, c.id)).map((c) => c.id),
  ));
  assert.deepEqual(
    HOME_ROW_CHOICES.filter((c) => rowShown(store.state().hidden, c.id)).map((c) => c.label),
    Object.values(HOME_ROWS),
  );
  await store.press('next-up', false);
  const drawn = HOME_ROW_CHOICES.filter((c) => rowShown(store.state().hidden, c.id)).map((c) => c.label);
  assert.deepEqual(drawn, ['continue watching', 'recently added movies', 'recently added shows', 'top rated']);
  // Told to the screen that draws home without a reload.
  assert.ok(seen.length > 0);
  assert.deepEqual(seen.at(-1)?.includes('next-up'), false);
  // With all five off, no row is left; with one back on, it is in its place.
  for (const c of HOME_ROW_CHOICES) await store.press(c.id, false);
  assert.deepEqual(HOME_ROW_CHOICES.filter((c) => rowShown(store.state().hidden, c.id)), []);
  await store.press('recently-added-shows', true);
  assert.deepEqual(HOME_ROW_CHOICES.filter((c) => rowShown(store.state().hidden, c.id)).map((c) => c.id), ['recently-added-shows']);
});

test("4.C26: another tab's save is followed by home", () => {
  const { store } = setup();
  let told = 0;
  store.subscribe(() => told++);
  store.heard(HOME_ROWS_PREFIX + 'parent', JSON.stringify(['top-rated']));
  assert.equal(rowShown(store.state().hidden, 'top-rated'), false);
  assert.equal(rowShown(store.state().hidden, 'next-up'), true);
  assert.ok(told > 0);
});

test('16.C28: where the server does not say features.home_rows, nothing is read, saved or applied: every row shows', async () => {
  const sent: string[] = [];
  const { store, local } = setup(['next-up'], {
    offered: () => false,
    read: async () => (sent.push('read'), ['next-up']),
    save: async () => (sent.push('save'), []),
  });
  local.setItem(HOME_ROWS_PREFIX + 'parent', JSON.stringify(['top-rated']));
  await store.read();
  await store.press('next-up', false);
  assert.deepEqual(sent, []);
  assert.deepEqual(store.hiddenNow(), []);
  assert.deepEqual(featuresFrom({ features: { home_rows: true } }).homeRows, true);
  assert.equal(featuresFrom({ features: { home_rows: 'true' } }).homeRows, false);
  assert.equal(featuresFrom({}).homeRows, false);
});

test('16.C28: the switches are busy while the choice is read, and refreshed as it is read again', async () => {
  let answer = ['next-up'];
  const { store } = setup([], { read: async () => answer });
  const reading = store.read();
  assert.equal(store.state().reading, true);
  await reading;
  assert.equal(store.state().reading, false);
  assert.deepEqual(store.state().hidden, ['next-up']);
  answer = ['top-rated'];
  await store.read();
  assert.deepEqual(store.state().hidden, ['top-rated']);
});

test('4.C26: with the hero gone and every row that has titles switched off, home is empty by the switches; a hero, a row left on or a library with no titles is not', () => {
  const none = { 'continue-watching': 0, 'next-up': 0, 'recently-added-movies': 0, 'recently-added-shows': 0, 'top-rated': 0 };
  const some = { ...none, 'recently-added-movies': 4, 'top-rated': 2 };
  const off = ['recently-added-movies', 'top-rated'];
  assert.equal(homeSwitchedOff(false, some, off), true);
  assert.equal(homeSwitchedOff(true, some, off), false);
  assert.equal(homeSwitchedOff(false, some, ['top-rated']), false);
  // Rows without titles need no switch off; all five off is the same.
  assert.equal(homeSwitchedOff(false, some, HOME_ROW_CHOICES.map((c) => c.id)), true);
  // A library with nothing keeps its own state (4.C22).
  assert.equal(homeSwitchedOff(false, none, HOME_ROW_CHOICES.map((c) => c.id)), false);
  assert.deepEqual(HOME_SWITCHED_OFF, { title: 'nothing on home', sentence: 'Every row is switched off in settings.', action: 'manage home' });
});
