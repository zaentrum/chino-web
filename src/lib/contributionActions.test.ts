// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACTION_TIMEOUT_MS,
  CANCEL,
  TOASTS_AT_ONCE,
  TOAST_MS,
  actionFailed,
  actionId,
  actionInit,
  actionPath,
  actionRuns,
  afterReread,
  closesFromBeside,
  focusAfter,
  outcomeOf,
  questionMove,
  questionOf,
  resendRenewed,
  followRows,
  sendAction,
  signedOut,
  toastOf,
  toasts,
  withinTime,
  type ActionFetch,
  type ActionInit,
  type ActionOutcome,
  type ResendEnd,
} from './contributionActions.ts';
import { CONTENT_LIMITS, contentOf, type ContentAction, type ContentRead, type Timers } from './contributionContent.ts';
import { CONTRIBUTIONS_PATH, contributionListOf, findContribution, type Contribution } from './contributions.ts';
import { NO_VIEW, framePage } from './addonPages.ts';
import { tabAccount } from './tabAccount.ts';

// An addon's actions (docs/chino, addons in the apps, 19.7), against what
// portal-api answered with the sample addon installed (harness/recorded/,
// harness/record.mjs), on a clock moved by hand.

type Recorded = {
  request: { method: string; path: string; body?: unknown };
  status: number;
  headers: Record<string, string>;
  body: unknown;
};

function recorded(name: string): Recorded {
  return JSON.parse(readFileSync(new URL(`../../harness/recorded/${name}.json`, import.meta.url), 'utf8'));
}

const LIST = contributionListOf(recorded('list').body)!;
function contribution(key: string): Contribution {
  const c = findContribution(LIST.contributions, 'sample', key);
  assert.ok(c, key);
  return c;
}
const TITLE = contribution('title');
const KEPT = contribution('kept');
const ADDON = TITLE.addonTitle;

/** The actions an answer declares, as the web reads them. */
function actionsIn(c: Contribution, name: string): ContentAction[] {
  const content = contentOf(recorded(name).body, c);
  assert.ok(content, name);
  if (content.template === 'detail') return content.detail.actions;
  if (content.template === 'list') return content.items.flatMap((i) => i.actions);
  return [];
}

const KEEP = actionsIn(TITLE, 'title-sintel')[0];
const LET_GO = actionsIn(KEPT, 'kept');

/** A fetch that answers as portal-api did, and keeps what it was asked. */
function portal(name: string) {
  const asked: { path: string; init: ActionInit }[] = [];
  const r = recorded(name);
  const fetch: ActionFetch = async (path, init) => {
    asked.push({ path, init });
    return { status: r.status, json: async () => structuredClone(r.body) };
  };
  return { fetch, asked };
}

/** A fetch that answers `status` with `body`. */
function answering(status: number, body: unknown): ActionFetch {
  return async () => ({ status, json: async () => body });
}

/** A clock moved by hand, with the time it shows. */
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
    now: () => now,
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

/** A promise the test settles by hand. */
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((ok, no) => {
    resolve = ok;
    reject = no;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((done) => setImmediate(done));

// ─── the request ─────────────────────────────────────────────────────────────

test('19.C12: the declared actions are read from the answers as the sample sent them', () => {
  assert.deepEqual(KEEP, { key: 'keep', label: 'keep', with: { id: 3 }, danger: false, confirm: '' });
  assert.equal(LET_GO.length, 3);
  for (const a of LET_GO) {
    assert.equal(a.key, 'let-go');
    assert.equal(a.danger, true);
    assert.match(a.confirm, /^Let go of .+\? It leaves the titles you kept\.$/);
  }
});

test('19.C12: an action goes to portal-api\'s own route, with its values as the body', () => {
  for (const [c, action, name] of [
    [TITLE, KEEP, 'keep-sintel'],
    [KEPT, LET_GO.find((a) => a.with.id === 3)!, 'let-go-sintel'],
    [KEPT, LET_GO.find((a) => a.with.id === 4)!, 'let-go-tears'],
    [KEPT, LET_GO.find((a) => a.with.id === 8)!, 'let-go-series'],
  ] as const) {
    const r = recorded(name);
    assert.equal(actionPath(c, action.key), r.request.path, name);
    assert.equal(r.request.method, 'POST');
    assert.deepEqual(JSON.parse(actionInit(action.with, 'tok', '').body), r.request.body, name);
  }
  // Each part is one segment, whatever an addon calls things.
  assert.equal(
    actionPath({ addon: 'a/b', key: 'c?d' }, 'e f#'),
    `${CONTRIBUTIONS_PATH}/a%2Fb/c%3Fd/actions/e%20f%23`,
  );
});

test('19.C12: the person\'s token goes to portal-api alone, never to the addon', async () => {
  const p = portal('keep-sintel');
  await sendAction(p.fetch, TITLE, KEEP, 'the-persons-token', 'de-CH, en;q=0.9');
  assert.equal(p.asked.length, 1);
  const { path, init } = p.asked[0];
  // A path of the page's own origin, under portal-api's route: never an
  // address of the addon's, never another origin.
  assert.ok(path.startsWith(`${CONTRIBUTIONS_PATH}/`), path);
  assert.doesNotMatch(path, /^[a-z]+:|^\/\//i);
  assert.deepEqual(init, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer the-persons-token',
      'Accept-Language': 'de-CH, en;q=0.9',
    },
    body: '{"id":3}',
    credentials: 'same-origin',
    redirect: 'error',
  });
  // No languages, no header for them.
  assert.equal('Accept-Language' in actionInit({ id: 3 }, 't', '').headers, false);
});

// ─── what it came to ─────────────────────────────────────────────────────────

test('19.C12: an action the addon took comes to its declared toast', async () => {
  for (const [c, action, name, toast] of [
    [TITLE, KEEP, 'keep-sintel', 'Kept Sintel'],
    [TITLE, { key: 'keep', with: { id: 4 } }, 'keep-tears', 'Kept Tears of Steel'],
    [TITLE, { key: 'keep', with: { id: 8 } }, 'keep-series', 'Kept Pioneer One'],
    [KEPT, { key: 'let-go', with: { id: 3 } }, 'let-go-sintel', 'Let go of Sintel'],
    [KEPT, { key: 'let-go', with: { id: 4 } }, 'let-go-tears', 'Let go of Tears of Steel'],
    [KEPT, { key: 'let-go', with: { id: 8 } }, 'let-go-series', 'Let go of Pioneer One'],
  ] as const) {
    assert.equal(recorded(name).status, 200, name);
    assert.deepEqual(await sendAction(portal(name).fetch, c, action, 't', ''), { done: true, toast }, name);
  }
});

test('19.C12: an addon\'s toast is plain text of 120 characters at the most; none is none', async () => {
  assert.equal(CONTENT_LIMITS.actionToast, 120);
  const long = toastOf({ done: { toast: 'x'.repeat(300) } });
  assert.equal(Array.from(long).length, 120);
  assert.equal(toastOf({ done: { toast: 'a\u0000b‮c' } }), 'a b c');
  for (const body of [{}, { done: {} }, { done: { toast: 7 } }, { done: { toast: '   ' } }, { done: 'yes' }, null, [], 'Kept']) {
    assert.equal(toastOf(body), '', JSON.stringify(body));
  }
  // Taken, but nothing to read: taken, without a toast.
  const unreadable: ActionFetch = async () => ({ status: 200, json: async () => { throw new SyntaxError('no JSON'); } });
  assert.deepEqual(await sendAction(unreadable, TITLE, KEEP, 't', ''), { done: true, toast: '' });
  assert.deepEqual(await sendAction(answering(204, null), TITLE, KEEP, 't', ''), { done: true, toast: '' });
});

test('19.C12: a refusal of portal-api or the addon comes to "refused it.", the rest to "didn\'t answer."', async () => {
  // As portal-api answered.
  for (const [c, action, name, status] of [
    [TITLE, { key: 'keep', with: { id: '3' } }, 'keep-bad-value', 400],
    [TITLE, { key: 'nope', with: { id: 3 } }, 'keep-no-such-action', 404],
    [TITLE, { key: 'keep', with: { id: 99 } }, 'keep-refused', 409],
    [KEPT, { key: 'let-go', with: { id: 3 } }, 'let-go-too-many', 429],
  ] as const) {
    const r = recorded(name);
    assert.equal(r.status, status, name);
    assert.equal(actionPath(c, action.key), r.request.path, name);
    assert.deepEqual(await sendAction(portal(name).fetch, c, action, 't', ''), { done: false, refused: true, status }, name);
  }
  assert.equal(recorded('let-go-too-many').headers['retry-after'], '60');
  // As portal-api answers where a sign-in may not, or the addon failed, or
  // took too long.
  assert.deepEqual(await sendAction(answering(403, { code: 'forbidden' }), TITLE, KEEP, 't', ''), { done: false, refused: true, status: 403 });
  assert.deepEqual(await sendAction(answering(502, { code: 'addon_failed' }), TITLE, KEEP, 't', ''), { done: false, refused: false, status: 502 });
  assert.deepEqual(await sendAction(answering(504, { code: 'addon_timeout' }), TITLE, KEEP, 't', ''), { done: false, refused: false, status: 504 });
  // Nothing answered, or a redirect the request didn't follow.
  const nothing: ActionFetch = async () => { throw new TypeError('Failed to fetch'); };
  assert.deepEqual(await sendAction(nothing, TITLE, KEEP, 't', ''), { done: false, refused: false, status: null });
  assert.deepEqual(outcomeOf(302, null), { done: false, refused: false, status: 302 });

  assert.equal(actionFailed(true, ADDON), "That didn't work: Sample addon refused it.");
  assert.equal(actionFailed(false, ADDON), "That didn't work: Sample addon didn't answer.");
});

// ─── the question ────────────────────────────────────────────────────────────

test('19.C12: an action that declares a question asks it first, in its own words', () => {
  assert.equal(questionOf(KEEP), null);
  const sintel = LET_GO.find((a) => a.with.id === 3)!;
  assert.deepEqual(questionOf(sintel), {
    title: 'let go',
    sentence: 'Let go of Sintel? It leaves the titles you kept.',
    cancel: 'cancel',
    confirm: 'let go',
    look: 'danger',
  });
  assert.equal(CANCEL, 'cancel');
  // A question on an action that is not a danger: the emphasized button.
  assert.equal(questionOf({ label: 'Keep', confirm: 'Keep it?', danger: false })?.look, 'primary');
  // As the addon wrote it, not lowered.
  assert.equal(questionOf({ label: 'Let Go', confirm: 'Sure?', danger: true })?.title, 'Let Go');
});

test('19.C12: the question\'s keys: Escape cancels, Tab goes round its controls and never leaves', () => {
  // Three controls: close, cancel, the confirming button.
  assert.deepEqual(questionMove('Escape', false, 1, 3), { cancel: true });
  assert.deepEqual(questionMove('Escape', false, -1, 3), { cancel: true });
  assert.deepEqual(questionMove('Tab', false, 2, 3), { focus: 0 });
  assert.deepEqual(questionMove('Tab', true, 0, 3), { focus: 2 });
  assert.equal(questionMove('Tab', false, 0, 3), null);
  assert.equal(questionMove('Tab', true, 2, 3), null);
  // On the dialog itself, or on something outside it.
  assert.deepEqual(questionMove('Tab', false, -1, 3), { focus: 0 });
  assert.deepEqual(questionMove('Tab', true, -1, 3), { focus: 2 });
  assert.deepEqual(questionMove('Tab', false, 0, 0), { focus: -1 });
  // Enter and Space are the buttons' own; the arrows nothing.
  for (const key of ['Enter', ' ', 'ArrowDown', 'a']) assert.equal(questionMove(key, false, 1, 3), null, key);
});

// ─── one at a time ───────────────────────────────────────────────────────────

test('19.C12: a button sends once while its action is under way; a double click sends one', async () => {
  let changes = 0;
  const runs = actionRuns(() => changes++);
  const answer = later<ActionOutcome>();
  let sent = 0;
  const settled: ActionOutcome[] = [];
  const send = () => {
    sent++;
    return answer.promise;
  };
  assert.equal(runs.busy(KEEP), false);
  assert.equal(runs.run(KEEP, send, (o) => settled.push(o)), true);
  assert.equal(runs.run(KEEP, send, (o) => settled.push(o)), false);
  assert.equal(runs.run({ key: 'keep', with: { id: 3 } }, send, (o) => settled.push(o)), false);
  assert.equal(sent, 1);
  assert.equal(runs.busy(KEEP), true);
  assert.equal(changes, 1);
  assert.deepEqual(settled, []);

  answer.resolve({ done: true, toast: 'Kept Sintel' });
  await flush();
  assert.equal(runs.busy(KEEP), false);
  assert.equal(changes, 2);
  assert.deepEqual(settled, [{ done: true, toast: 'Kept Sintel' }]);
  // Free again: the next press sends.
  assert.equal(runs.run(KEEP, async () => ({ done: true, toast: '' }), () => {}), true);
});

test('19.C12: each row\'s action is a button of its own', async () => {
  const runs = actionRuns(() => {});
  const [a, b] = [LET_GO[0], LET_GO[1]];
  assert.notEqual(actionId(a), actionId(b));
  assert.equal(actionId({ key: 'k', with: { a: 1, b: 2 } }), actionId({ key: 'k', with: { b: 2, a: 1 } }));
  assert.notEqual(actionId({ key: 'k', with: { id: 3 } }), actionId({ key: 'k', with: { id: '3' } }));
  const answer = later<ActionOutcome>();
  assert.equal(runs.run(a, () => answer.promise, () => {}), true);
  assert.equal(runs.busy(a), true);
  assert.equal(runs.busy(b), false);
  assert.equal(runs.run(b, async () => ({ done: true, toast: '' }), () => {}), true);
  answer.resolve({ done: true, toast: '' });
  await flush();
});

test('19.C12: what an action comes to after the page went settles nothing', async () => {
  let changes = 0;
  const runs = actionRuns(() => changes++);
  const answer = later<ActionOutcome>();
  const settled: ActionOutcome[] = [];
  runs.run(KEEP, () => answer.promise, (o) => settled.push(o));
  assert.equal(changes, 1);
  runs.stop();
  assert.equal(runs.busy(KEEP), false);
  answer.resolve({ done: true, toast: 'Kept Sintel' });
  await flush();
  assert.deepEqual(settled, []);
  assert.equal(changes, 1);
  // Nor does a page that went send.
  let sent = 0;
  assert.equal(runs.run(KEEP, async () => (sent++, { done: true, toast: '' }), () => {}), false);
  assert.equal(sent, 0);
});

test('19.C12: a send that throws comes to "didn\'t answer."', async () => {
  const runs = actionRuns(() => {});
  const settled: ActionOutcome[] = [];
  runs.run(KEEP, () => Promise.reject(new Error('gone')), (o) => settled.push(o));
  await flush();
  assert.deepEqual(settled, [{ done: false, refused: false, status: null }]);
  assert.equal(runs.busy(KEEP), false);
});

test('19.C12: the whole way, as a page sends it: one request, then the toast', async () => {
  const p = portal('keep-sintel');
  const inFlight = later<void>();
  const gated: ActionFetch = async (path, init) => {
    await inFlight.promise;
    return p.fetch(path, init);
  };
  const runs = actionRuns(() => {});
  const settled: ActionOutcome[] = [];
  const press = () => runs.run(KEEP, () => sendAction(gated, TITLE, KEEP, 't', ''), (o) => settled.push(o));
  assert.equal(press(), true);
  assert.equal(press(), false);
  inFlight.resolve();
  await flush();
  await flush();
  assert.equal(p.asked.length, 1);
  assert.deepEqual(settled, [{ done: true, toast: 'Kept Sintel' }]);
});

// ─── the focus afterwards ────────────────────────────────────────────────────

test('19.C12: the focus goes back to the button that sent the action, else to the page\'s heading', () => {
  const button = (there: boolean, enabled = true) => ({ there, enabled, row: null });
  assert.deepEqual(focusAfter(false, button(true)), { to: 'stay' });
  assert.deepEqual(focusAfter(false, null), { to: 'stay' });
  assert.deepEqual(focusAfter(true, button(true)), { to: 'sender' });
  // A page's button that went with the action (keep became let go), or still rests.
  assert.deepEqual(focusAfter(true, button(false)), { to: 'heading' });
  assert.deepEqual(focusAfter(true, button(true, false)), { to: 'heading' });
  assert.deepEqual(focusAfter(true, null), { to: 'heading' });
});

test("19.C12: a row let go of: the focus on the menu of the row in its place, else the one before, the heading only where none is left", () => {
  const row = (index: number) => ({ there: false, enabled: true, row: index });
  // Three rows, the first let go of: the two left, the first of them now in its place.
  assert.deepEqual(focusAfter(true, row(0), [true, true]), { to: 'row', index: 0 });
  // The middle one.
  assert.deepEqual(focusAfter(true, row(1), [true, true]), { to: 'row', index: 1 });
  // The last one: the row before it, no jump to the top of a long list.
  assert.deepEqual(focusAfter(true, row(2), [true, true]), { to: 'row', index: 1 });
  // Rows without a menu are passed over, after it, then before it.
  assert.deepEqual(focusAfter(true, row(1), [true, false, true]), { to: 'row', index: 2 });
  assert.deepEqual(focusAfter(true, row(1), [true, false, false]), { to: 'row', index: 0 });
  // None left, or none with a menu.
  assert.deepEqual(focusAfter(true, row(0), []), { to: 'heading' });
  assert.deepEqual(focusAfter(true, row(0), [false, false]), { to: 'heading' });
  // The row is still there: its own menu.
  assert.deepEqual(focusAfter(true, { there: true, enabled: true, row: 1 }, [true, true, true]), { to: 'sender' });
});

test('19.C12: each row keeps its key while the rows before it go', () => {
  const items = (recorded('kept').body as { items: { title: string; open: unknown; actions: ContentAction[] }[] }).items.map((i) => ({
    title: i.title,
    open: i.open ?? null,
    actions: (i.actions ?? []).map((a) => ({ key: a.key, with: a.with })),
  }));
  assert.equal(items.length, 3);
  const all = followRows(null, items);
  assert.equal(new Set(all.keys).size, 3);
  // The first row let go of: the others keep theirs, so a menu stays with its row.
  assert.deepEqual(followRows(all, items.slice(1)).keys, all.keys.slice(1));
  assert.deepEqual(followRows(all, [items[0], items[2]]).keys, [all.keys[0], all.keys[2]]);
});

const followed = (title: string, open: unknown, ...values: Record<string, string | number>[]) => ({ title, open, actions: values.map((v) => ({ with: v })) });
const PAGE = { item: 'one-page' };

test('19.C12: a row is known by where it leads and the values its actions carry', () => {
  const one = followRows(null, [followed('A', PAGE, { id: 1 }), followed('A', PAGE, { id: 2 })]);
  // Told apart by their values, in either order, and under any title.
  assert.deepEqual(followRows(one, [followed('B', PAGE, { id: 2 })]).keys, [one.keys[1]]);
  // One button more with the same values, or their names in another order.
  const two = followRows(null, [followed('A', null, { id: 8, at: 1 })]);
  assert.deepEqual(followRows(two, [followed('B', null, { at: 1, id: 8 }, { id: 8, at: 1 })]).keys, two.keys);
  // With neither an open nor a value, by its title.
  const three = followRows(null, [followed('A', null), followed('B', null)]);
  assert.deepEqual(followRows(three, [followed('B', null)]).keys, [three.keys[1]]);
  // Another title in its place is another row.
  assert.ok(!three.keys.includes(followRows(three, [followed('C', null)]).keys[0]));
});

test('19.C12: rows known by the same: one of them leaving closes the menus of the others', () => {
  const a = followRows(null, [followed('A', PAGE), followed('B', PAGE)]);
  const stay = followRows(a, [followed('B', PAGE), followed('A', PAGE)]);
  assert.deepEqual(stay.keys, [a.keys[1], a.keys[0]]);
  assert.deepEqual(stay.closes, [0, 0]);
  // The one left is followed by its title.
  const gone = followRows(a, [followed('B', PAGE)]);
  assert.deepEqual(gone.keys, [a.keys[1]]);
  assert.deepEqual(gone.closes, [1]);
  // Alike in title too: which one is left can't be told, so it is a new row.
  const same = followRows(null, [followed('A', PAGE), followed('A', PAGE)]);
  assert.equal(new Set(same.keys).size, 2);
  assert.deepEqual(followRows(same, same.items).keys, same.keys);
  assert.ok(!same.keys.includes(followRows(same, [followed('A', PAGE)]).keys[0]));
});

test('19.C12: a row not known so is matched by its title, where that stands once in both reads', () => {
  const a = followRows(null, [followed('A', null, { id: 1 }), followed('B', null, { id: 2 })]);
  assert.deepEqual(followRows(a, [followed('A', PAGE, { id: 3 })]).keys, [a.keys[0]]);
  // Twice in the new read: neither is it.
  const two = followRows(a, [followed('A', null, { id: 3 }), followed('A', null, { id: 4 })]);
  assert.equal(two.keys.filter((k) => a.keys.includes(k)).length, 0);
  // Twice in the old read: neither is it.
  const b = followRows(null, [followed('A', null, { id: 1 }), followed('A', null, { id: 2 })]);
  assert.ok(!b.keys.includes(followRows(b, [followed('A', null, { id: 3 })]).keys[0]));
});

// ─── no answer for ever ──────────────────────────────────────────────────────

test("19.C12: an action nothing answers stops after 15 seconds and didn't answer", async () => {
  assert.equal(ACTION_TIMEOUT_MS, 15_000);
  const c = clock();
  let signal: AbortSignal | null = null;
  const settled: ActionOutcome[] = [];
  void withinTime(c.timers, ACTION_TIMEOUT_MS, (s) => {
    signal = s;
    return new Promise<ActionOutcome>(() => {});
  }).then((o) => settled.push(o));
  c.tick(14_999);
  await flush();
  assert.deepEqual(settled, []);
  assert.equal(signal!.aborted, false);
  c.tick(1);
  await flush();
  assert.deepEqual(settled, [{ done: false, refused: false, status: null }]);
  // The request is stopped.
  assert.equal(signal!.aborted, true);
  assert.equal(c.pending, 0);
});

test('19.C12: an answer in time clears the timer; one too late counts for nothing', async () => {
  const c = clock();
  const answer = later<ActionOutcome>();
  const settled: ActionOutcome[] = [];
  void withinTime(c.timers, ACTION_TIMEOUT_MS, () => answer.promise).then((o) => settled.push(o));
  c.tick(3000);
  answer.resolve({ done: true, toast: 'Kept Sintel' });
  await flush();
  assert.deepEqual(settled, [{ done: true, toast: 'Kept Sintel' }]);
  assert.equal(c.pending, 0);

  const late = later<ActionOutcome>();
  const after: ActionOutcome[] = [];
  void withinTime(c.timers, ACTION_TIMEOUT_MS, () => late.promise).then((o) => after.push(o));
  c.tick(ACTION_TIMEOUT_MS);
  late.resolve({ done: true, toast: 'Kept Sintel' });
  await flush();
  assert.deepEqual(after, [{ done: false, refused: false, status: null }]);

  // A clock that runs a timer it was told to clear changes nothing either.
  const stubborn = clock();
  const kept: ActionOutcome[] = [];
  const t: Timers = { setTimeout: stubborn.timers.setTimeout, clearTimeout: () => {} };
  let inTime: AbortSignal | null = null;
  void withinTime(t, ACTION_TIMEOUT_MS, async (signal) => {
    inTime = signal;
    return { done: true, toast: 'Kept Sintel' };
  }).then((o) => kept.push(o));
  await flush();
  stubborn.tick(ACTION_TIMEOUT_MS);
  await flush();
  assert.deepEqual(kept, [{ done: true, toast: 'Kept Sintel' }]);
  assert.equal(inTime!.aborted, false);

  // A send that throws is no answer, at once.
  const thrown: ActionOutcome[] = [];
  void withinTime(c.timers, ACTION_TIMEOUT_MS, () => Promise.reject(new Error('x'))).then((o) => thrown.push(o));
  await flush();
  assert.deepEqual(thrown, [{ done: false, refused: false, status: null }]);
  assert.equal(c.pending, 0);
});

test('19.C12: the stop reaches the request, which then didn\'t answer', async () => {
  const c = clock();
  const asked: ActionInit[] = [];
  const hangs: ActionFetch = (_path, init) =>
    new Promise((_ok, no) => {
      asked.push(init);
      init.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')));
    });
  const settled: ActionOutcome[] = [];
  void withinTime(c.timers, ACTION_TIMEOUT_MS, (signal) => sendAction(hangs, TITLE, KEEP, 't', '', signal)).then((o) => settled.push(o));
  await flush();
  assert.equal(asked.length, 1);
  assert.ok(asked[0].signal instanceof AbortSignal);
  c.tick(ACTION_TIMEOUT_MS);
  await flush();
  assert.equal(asked[0].signal?.aborted, true);
  assert.deepEqual(settled, [{ done: false, refused: false, status: null }]);
});

// ─── a sign-in that expired ──────────────────────────────────────────────────

test('19.C12: a 401 goes the app\'s way with an expired sign-in, not the banner', async () => {
  const expired = await sendAction(answering(401, { code: 'unauthorized' }), TITLE, KEEP, 't', '');
  assert.deepEqual(expired, { done: false, refused: true, status: 401 });
  assert.equal(signedOut(expired), true);
  for (const o of [
    { done: false, refused: true, status: 403 },
    { done: false, refused: false, status: null },
    { done: true, toast: '' },
  ] as ActionOutcome[]) {
    assert.equal(signedOut(o), false, JSON.stringify(o));
  }
});

/** An access token as the identity provider issues it, of account `sub`. */
function tokenFor(sub: string, n: number): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'RS256' })}.${b64({ sub, n })}.signature`;
}
const REFUSED = tokenFor('viewer', 1);
const RENEWED = tokenFor('viewer', 2);

/** The tab's account, as the app keeps it (lib/tabAccount.ts), loaded for `sub`. */
function tabOf(sub: string): (bearer: string) => boolean {
  const tab = tabAccount({ forgetTab: () => {}, reload: () => {} });
  tab.loaded(tokenFor(sub, 0));
  return (bearer) => tab.mayWrite(bearer);
}

test('19.C12: once the sign-in renewed, the action is sent again once, with the renewed token, never with the one refused', () => {
  const c = clock();
  const ends: ResendEnd[] = [];
  const r = resendRenewed(c.timers, ACTION_TIMEOUT_MS, REFUSED, tabOf('viewer'), (how) => ends.push(how));
  // The renewal resolved a render before its token is the page's: the page
  // still holds the token refused.
  r.bearer(REFUSED);
  r.bearer(null);
  r.bearer(undefined);
  r.bearer('');
  c.tick(1000);
  r.bearer(REFUSED);
  assert.deepEqual(ends, []);
  // The render that brings the renewed one.
  r.bearer(RENEWED);
  assert.deepEqual(ends, [{ to: 'send', bearer: RENEWED }]);
  assert.equal(c.pending, 0);
  // Once: a token after it, the one refused, and the time change nothing.
  r.bearer(tokenFor('viewer', 3));
  r.bearer(REFUSED);
  c.tick(ACTION_TIMEOUT_MS);
  assert.deepEqual(ends, [{ to: 'send', bearer: RENEWED }]);

  // A clock that runs a timer it was told to clear gives nothing up after it.
  const stubborn = clock();
  const kept: ResendEnd[] = [];
  const t: Timers = { setTimeout: stubborn.timers.setTimeout, clearTimeout: () => {} };
  resendRenewed(t, ACTION_TIMEOUT_MS, REFUSED, () => true, (how) => kept.push(how)).bearer(RENEWED);
  stubborn.tick(ACTION_TIMEOUT_MS);
  assert.deepEqual(kept, [{ to: 'send', bearer: RENEWED }]);
});

test("19.C12: a renewal that came back with the token refused: given up after 15 seconds, didn't answer, and not asked again", () => {
  const c = clock();
  const ends: ResendEnd[] = [];
  const r = resendRenewed(c.timers, ACTION_TIMEOUT_MS, REFUSED, tabOf('viewer'), (how) => ends.push(how));
  r.bearer(REFUSED);
  c.tick(ACTION_TIMEOUT_MS - 1);
  r.bearer(REFUSED);
  assert.deepEqual(ends, []);
  c.tick(1);
  assert.deepEqual(ends, [{ to: 'give-up' }]);
  assert.equal(c.pending, 0);
  // The page says so as of an addon that didn't answer.
  assert.equal(actionFailed(false, ADDON), `That didn't work: ${ADDON} didn't answer.`);
  // A token that comes after that sends nothing.
  r.bearer(RENEWED);
  c.tick(ACTION_TIMEOUT_MS);
  assert.deepEqual(ends, [{ to: 'give-up' }]);
});

test('19.C12: an action waiting for its renewed sign-in: after the page went, nothing is sent and nothing said', () => {
  const c = clock();
  const ends: ResendEnd[] = [];
  const r = resendRenewed(c.timers, ACTION_TIMEOUT_MS, REFUSED, tabOf('viewer'), (how) => ends.push(how));
  c.tick(500);
  r.stop();
  assert.equal(c.pending, 0);
  r.bearer(RENEWED);
  c.tick(ACTION_TIMEOUT_MS);
  assert.deepEqual(ends, []);
  // Stopped twice, or after it ended, changes nothing.
  r.stop();
  assert.deepEqual(ends, []);
});

test("19.C12: a renewed sign-in of another account: the action isn't sent under it", () => {
  const c = clock();
  const ends: ResendEnd[] = [];
  const r = resendRenewed(c.timers, ACTION_TIMEOUT_MS, REFUSED, tabOf('viewer'), (how) => ends.push(how));
  r.bearer(tokenFor('someone-else', 2));
  assert.deepEqual(ends, [{ to: 'drop' }]);
  assert.equal(c.pending, 0);
  // Nothing after it: neither its own account's token nor the time.
  r.bearer(RENEWED);
  c.tick(ACTION_TIMEOUT_MS);
  assert.deepEqual(ends, [{ to: 'drop' }]);
});

test('19.C12: the whole way of a 401: refused with the expired token, taken with the renewed one', async () => {
  const c = clock();
  const r = recorded('keep-sintel');
  const asked: string[] = [];
  // portal-api: the expired token is refused, the renewed one taken.
  const fetchAction: ActionFetch = async (_path, init) => {
    asked.push(init.headers.Authorization);
    if (init.headers.Authorization === `Bearer ${REFUSED}`) return { status: 401, json: async () => ({ code: 'unauthorized' }) };
    return { status: r.status, json: async () => structuredClone(r.body) };
  };
  const first = await sendAction(fetchAction, TITLE, KEEP, REFUSED, '');
  assert.equal(signedOut(first), true);
  const outcomes: ActionOutcome[] = [];
  const resend = resendRenewed(c.timers, ACTION_TIMEOUT_MS, REFUSED, tabOf('viewer'), (how) => {
    if (how.to === 'send') void sendAction(fetchAction, TITLE, KEEP, how.bearer, '').then((o) => outcomes.push(o));
  });
  // The renewal resolved: the page still holds the token refused.
  resend.bearer(REFUSED);
  await flush();
  assert.deepEqual(asked, [`Bearer ${REFUSED}`]);
  // A render later, the renewed one.
  resend.bearer(RENEWED);
  await flush();
  assert.deepEqual(asked, [`Bearer ${REFUSED}`, `Bearer ${RENEWED}`]);
  assert.deepEqual(outcomes, [{ done: true, toast: 'Kept Sintel' }]);
});

// ─── the question and the double click ───────────────────────────────────────

test('19.C12: a double click that opens the question doesn\'t close it; a click beside it does', () => {
  // The second click of the double click lands beside the question just opened.
  assert.equal(closesFromBeside(true, 2), false);
  assert.equal(closesFromBeside(true, 3), false);
  // Pressed inside it and let go beside it: no click beside it.
  assert.equal(closesFromBeside(false, 1), false);
  assert.equal(closesFromBeside(true, 1), true);
  // A tap or a click whose browser counts none.
  assert.equal(closesFromBeside(true, 0), true);
});

// ─── leaving through the rail or the tabs ────────────────────────────────────

test('19.C12: a view of the rail or a tab chosen leaves the page, and its toasts with it', () => {
  const page = { bar: 'bar', body: 'body' };
  assert.equal(framePage(page, NO_VIEW), page);
  for (const view of ['home', 'movies', 'series', 'watchlist', 'zap', 'settings', 'search']) assert.equal(framePage(page, view), null, view);
  assert.equal(framePage(undefined, NO_VIEW), null);
  assert.equal(framePage(null, NO_VIEW), null);
});

// ─── the content read again ──────────────────────────────────────────────────

test('19.C12: the content read again replaces what shows; a read that failed changes nothing', () => {
  const before = { phase: 'answered', content: contentOf(recorded('title-sintel').body, TITLE)! } as ContentRead;
  const again = { phase: 'answered', content: contentOf(recorded('title-sintel-kept').body, TITLE)! } as ContentRead;
  assert.equal(afterReread(before, again), again);
  for (const status of [null, 0, 500, 502, 504, 429, 403]) {
    assert.equal(afterReread(before, { phase: 'failed', status }), before, String(status));
  }
  assert.equal(afterReread(before, { phase: 'loading' }), before);
  // The contribution is gone: the page says so.
  const gone: ContentRead = { phase: 'failed', status: 404 };
  assert.equal(afterReread(before, gone), gone);
  // Read again, the title's page now offers to let it go.
  assert.ok(again.phase === 'answered' && again.content.template === 'detail');
  assert.equal(again.content.detail.actions[0].key, 'let-go');
});

// ─── the toasts ──────────────────────────────────────────────────────────────

test('19.C12: a toast stays five seconds, then leaves by itself', () => {
  const c = clock();
  const t = toasts(c.timers, c.now);
  let heard = 0;
  const stop = t.subscribe(() => heard++);
  t.show('Kept Sintel');
  assert.deepEqual(t.shown().map((x) => x.text), ['Kept Sintel']);
  assert.equal(heard, 1);
  assert.equal(TOAST_MS, 5000);
  c.tick(4999);
  assert.equal(t.shown().length, 1);
  c.tick(1);
  assert.equal(t.shown().length, 0);
  assert.equal(heard, 2);
  assert.equal(c.pending, 0);
  stop();
  t.show('Kept Tears of Steel');
  assert.equal(heard, 2);
});

test('19.C12: no toast where the addon declares none', () => {
  const c = clock();
  const t = toasts(c.timers, c.now);
  let heard = 0;
  t.subscribe(() => heard++);
  t.show('');
  assert.equal(t.shown().length, 0);
  assert.equal(heard, 0);
  assert.equal(c.pending, 0);
});

test('19.C12: three toasts at the most, the oldest leaving first', () => {
  const c = clock();
  const t = toasts(c.timers, c.now);
  assert.equal(TOASTS_AT_ONCE, 3);
  for (const text of ['one', 'two', 'three', 'four']) {
    t.show(text);
    c.tick(1000);
  }
  assert.deepEqual(t.shown().map((x) => x.text), ['two', 'three', 'four']);
  // The one that left took its timer with it.
  assert.equal(c.pending, 3);
  // 'two' came at 1 s, so it leaves at 6 s.
  c.tick(1999);
  assert.deepEqual(t.shown().map((x) => x.text), ['two', 'three', 'four']);
  c.tick(1);
  assert.deepEqual(t.shown().map((x) => x.text), ['three', 'four']);
});

test('19.C12: a toast the pointer rests on waits, and leaves after the rest of its time', () => {
  const c = clock();
  const t = toasts(c.timers, c.now);
  t.show('Kept Sintel');
  const id = t.shown()[0].id;
  c.tick(2000);
  t.pause(id);
  assert.equal(c.pending, 0);
  c.tick(60_000);
  assert.equal(t.shown().length, 1);
  t.pause(id); // twice is once
  t.resume(id);
  c.tick(2999);
  assert.equal(t.shown().length, 1);
  c.tick(1);
  assert.equal(t.shown().length, 0);
  // A toast that left can't be paused or resumed into showing.
  t.pause(id);
  t.resume(id);
  assert.equal(c.pending, 0);
});

test('19.C12: leaving the frame takes every toast and its timer with it', () => {
  const c = clock();
  const t = toasts(c.timers, c.now);
  t.show('one');
  t.show('two');
  t.pause(t.shown()[0].id);
  t.clear();
  assert.equal(t.shown().length, 0);
  assert.equal(c.pending, 0);
  c.tick(10_000);
  assert.equal(t.shown().length, 0);
});
