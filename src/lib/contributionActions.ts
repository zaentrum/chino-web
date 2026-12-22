// An addon's actions (docs/chino, addons in the apps, 19.7): a button on a
// page for one thing, an item in a list row's menu. An action is sent to
// portal-api alone - POST /api/portal/contributions/chino/{addon}/{key}/
// actions/{action}, with the values of its `with` as its body and the
// person's bearer - which signs a pass of its own for the addon's call: the
// person's token never reaches the addon (19.4.1, 19.4.2). The app never
// builds an address of the addon's.
//
// While an action is sent its button rests, so a second press sends nothing
// (actionRuns). Once the addon took it the app shows the declared toast and
// reads the contribution again, keeping what shows until the new answer is
// in (afterReread); where it failed, the warning banner says so in the
// app's own sentence (19.13), no toast, and nothing on the page changes.
//
// Pure: contributionActions.test.ts runs it under node --test.

import { CONTRIBUTIONS_PATH, plainText, type Contribution } from './contributions.ts';
import { CONTENT_LIMITS, type ContentAction, type ContentRead, type Timers } from './contributionContent.ts';

// ─── the request ─────────────────────────────────────────────────────────────

/** portal-api's route for action `action` of contribution `c`. */
export function actionPath(c: Pick<Contribution, 'addon' | 'key'>, action: string): string {
  return `${CONTRIBUTIONS_PATH}/${encodeURIComponent(c.addon)}/${encodeURIComponent(c.key)}/actions/${encodeURIComponent(action)}`;
}

/** What an action's request is: a POST of its values as JSON, with the
 *  person's bearer and their languages, to the page's own origin, following
 *  no redirect - a bearer goes to portal-api and nowhere else. */
export interface ActionInit {
  method: 'POST';
  headers: Record<string, string>;
  body: string;
  credentials: 'same-origin';
  redirect: 'error';
  /** Stops the request once it took too long (withinTime). */
  signal?: AbortSignal;
}

export function actionInit(
  values: Readonly<Record<string, string | number>>,
  bearer: string,
  languages: string,
  signal?: AbortSignal,
): ActionInit {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${bearer}`,
  };
  if (languages) headers['Accept-Language'] = languages;
  const init: ActionInit = { method: 'POST', headers, body: JSON.stringify(values), credentials: 'same-origin', redirect: 'error' };
  if (signal) init.signal = signal;
  return init;
}

/** A fetch as an action needs it: the browser's, or a test's. */
export type ActionFetch = (path: string, init: ActionInit) => Promise<{ status: number; json(): Promise<unknown> }>;

// ─── what it came to ─────────────────────────────────────────────────────────

/** What an action came to: taken, with the toast portal-api filled ('' where
 *  the addon declares none); or failed - refused, where portal-api or the
 *  addon said no (a 4xx: a value, a contribution gone, the addon's refusal,
 *  too many), else not answered (nothing answered, or a 5xx). */
export type ActionOutcome =
  | { done: true; toast: string }
  | { done: false; refused: boolean; status: number | null };

/** The toast of an answer: `done.toast`, plain text, 120 characters at the
 *  most; '' where there is none. */
export function toastOf(body: unknown): string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return '';
  const done = (body as { done?: unknown }).done;
  if (!done || typeof done !== 'object' || Array.isArray(done)) return '';
  return plainText((done as { toast?: unknown }).toast, CONTENT_LIMITS.actionToast).trim();
}

/** What an answer of `status` comes to, its body read where it was taken. */
export function outcomeOf(status: number | null, body: unknown): ActionOutcome {
  if (status !== null && status >= 200 && status < 300) return { done: true, toast: toastOf(body) };
  return { done: false, refused: status !== null && status >= 400 && status < 500, status };
}

/**
 * Sends action `action` of contribution `c` to portal-api, with its values,
 * and says what it came to. A request nothing answered, or that was
 * redirected, failed without a status; a body of a taken action that can't
 * be read is a taken action without a toast.
 */
export async function sendAction(
  fetchAction: ActionFetch,
  c: Pick<Contribution, 'addon' | 'key'>,
  action: Pick<ContentAction, 'key' | 'with'>,
  bearer: string,
  languages: string,
  signal?: AbortSignal,
): Promise<ActionOutcome> {
  let answer: Awaited<ReturnType<ActionFetch>>;
  try {
    answer = await fetchAction(actionPath(c, action.key), actionInit(action.with, bearer, languages, signal));
  } catch {
    return outcomeOf(null, null);
  }
  let body: unknown = null;
  if (answer.status >= 200 && answer.status < 300) {
    try {
      body = await answer.json();
    } catch {
      body = null;
    }
  }
  return outcomeOf(answer.status, body);
}

/** How long an action is waited for: portal-api gives the addon ten
 *  seconds, and a connection that hangs past that is no answer. */
export const ACTION_TIMEOUT_MS = 15_000;

/**
 * Sends with `send` and says what it came to, or, where nothing came within
 * `ms`, stops the request and says it wasn't answered: an action's button
 * never rests for ever. What comes after that counts for nothing; one that
 * came in time clears the timer.
 */
export function withinTime(
  timers: Timers,
  ms: number,
  send: (signal: AbortSignal) => Promise<ActionOutcome>,
): Promise<ActionOutcome> {
  const stop = new AbortController();
  return new Promise<ActionOutcome>((resolve) => {
    let over = false;
    const timer = timers.setTimeout(() => {
      if (over) return;
      over = true;
      stop.abort();
      resolve(outcomeOf(null, null));
    }, ms);
    const end = (outcome: ActionOutcome) => {
      if (over) return;
      over = true;
      timers.clearTimeout(timer);
      resolve(outcome);
    };
    send(stop.signal).then(end, () => end(outcomeOf(null, null)));
  });
}

/** Whether an action failed on the person's sign-in (401): the app's own
 *  way with an expired sign-in takes it from there - renewed silently once
 *  and the action sent again with the renewed token (resendRenewed), else
 *  to sign-in (components/CouldntLoad.tsx useSignInAgain, lib/signInAgain.ts)
 *  - rather than the banner. */
export function signedOut(outcome: ActionOutcome): boolean {
  return !outcome.done && outcome.status === 401;
}

/** What an action whose sign-in expired comes to once the sign-in renewed:
 *  sent again with the renewed token; given up, where none came in time; or
 *  dropped, where the token is another account's - the tab loads anew for
 *  that one (auth/tabAccount.ts) and writes nothing under it. */
export type ResendEnd = { to: 'send'; bearer: string } | { to: 'give-up' } | { to: 'drop' };

/** An action waiting for its renewed sign-in to be the page's. */
export interface Resend {
  /** The token the page holds, each time it changes. */
  bearer(token: string | null | undefined): void;
  /** The page went: nothing is sent, and nothing said. */
  stop(): void;
}

/**
 * An action whose sign-in expired (401), sent again once the renewed sign-in
 * is the page's: a renewal's promise resolves before the provider's user
 * changes - react-oidc-context's USER_LOADED comes a render later - so the
 * token the page held then is still the one refused. It is sent with the
 * first token the page holds that isn't `refused`, and only one of the tab's
 * account (`mayWrite`); where none comes within `ms` - a renewal that came
 * back with the same token - it is given up, and not asked again. `end` is
 * called once at the most.
 */
export function resendRenewed(
  timers: Timers,
  ms: number,
  refused: string,
  mayWrite: (bearer: string) => boolean,
  end: (how: ResendEnd) => void,
): Resend {
  let over = false;
  const timer = timers.setTimeout(() => {
    if (over) return;
    over = true;
    end({ to: 'give-up' });
  }, ms);
  const finish = () => {
    over = true;
    timers.clearTimeout(timer);
  };
  return {
    bearer(token) {
      if (over || !token || token === refused) return;
      finish();
      end(mayWrite(token) ? { to: 'send', bearer: token } : { to: 'drop' });
    },
    stop: finish,
  };
}

// ─── the question ────────────────────────────────────────────────────────────

/** The question before an action (figure 19.19, 19.13): its title and its
 *  confirming button are the action's label, its sentence the addon's, and
 *  the confirming button is the danger button where the addon marks the
 *  action so, else the emphasized one, after **cancel**. null where the
 *  addon declares no question: the action is sent at once. */
export interface Question {
  title: string;
  sentence: string;
  cancel: string;
  confirm: string;
  look: 'danger' | 'primary';
}

export const CANCEL = 'cancel';

export function questionOf(action: Pick<ContentAction, 'label' | 'confirm' | 'danger'>): Question | null {
  if (!action.confirm) return null;
  return { title: action.label, sentence: action.confirm, cancel: CANCEL, confirm: action.label, look: action.danger ? 'danger' : 'primary' };
}

/** What a key does in the question, whose control `at` has the focus (-1:
 *  the dialog itself) among `count`: Escape cancels it; Tab and Shift+Tab go
 *  round its controls and never leave it. null for a key it leaves alone, or
 *  a Tab the browser moves on its own. The dialog takes its keys itself. */
export type QuestionMove = { cancel: true } | { focus: number };

export function questionMove(key: string, shift: boolean, at: number, count: number): QuestionMove | null {
  if (key === 'Escape') return { cancel: true };
  if (key !== 'Tab') return null;
  if (count === 0) return { focus: -1 };
  if (at < 0 || at >= count) return { focus: shift ? count - 1 : 0 };
  if (shift && at === 0) return { focus: count - 1 };
  if (!shift && at === count - 1) return { focus: 0 };
  return null;
}

/** Whether a click beside the question closes it: only one that both
 *  started and ended beside it, and not the second click of a double click
 *  whose first opened it. */
export function closesFromBeside(pressedBeside: boolean, clicks: number): boolean {
  return pressedBeside && clicks <= 1;
}

/** "That didn't work: requests refused it." or "… didn't answer." (19.13). */
export function actionFailed(refused: boolean, addonTitle: string): string {
  return `That didn't work: ${addonTitle} ${refused ? 'refused it.' : "didn't answer."}`;
}

// ─── one at a time ───────────────────────────────────────────────────────────

/** A list's row, as far as it is known from one read to the next. */
export interface FollowedRow {
  title: string;
  open: unknown;
  actions: readonly Pick<ContentAction, 'with'>[];
}

/** A list as one read showed it, its rows followed from the read before. */
export interface FollowedRows {
  items: readonly FollowedRow[];
  /** Each row's own key, no two alike: the same as long as it is the same row. */
  keys: readonly string[];
  /** Each row's count of the reads its open menu had to close at. */
  closes: readonly number[];
  /** The number of the next new key. */
  next: number;
}

/** A value as one text, whatever the order its names came in. */
function canonical(value: unknown): string {
  if (!value || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  const of = value as Record<string, unknown>;
  return `{${Object.keys(of).sort().map((n) => `${JSON.stringify(n)}:${canonical(of[n])}`).join(',')}}`;
}

/** What a row is known by: where it leads and the values its actions carry,
 *  not their names; its title where it has neither. */
function knownBy(row: FollowedRow): string {
  const values = [...new Set(row.actions.map((a) => canonical(a.with)))].filter((v) => v !== '{}').sort();
  if (!row.open && values.length === 0) return `title ${row.title}`;
  return `row ${canonical(row.open ?? null)} ${values.join(' ')}`;
}

/** The places of each of `names`, by name. */
function placesBy(names: readonly string[]): Map<string, number[]> {
  const by = new Map<string, number[]>();
  names.forEach((name, i) => by.set(name, [...(by.get(name) ?? []), i]));
  return by;
}

/**
 * The rows of a list just read, followed from the read `before` (null for the
 * first). A row is the one known by the same (knownBy). Rows known by the
 * same are told apart by their titles; where one of them left, no menu of
 * theirs stays open. A row that can't be matched so is the one of its title,
 * where that title stands once in both reads. Any other row is a new one.
 */
export function followRows(before: FollowedRows | null, items: readonly FollowedRow[]): FollowedRows {
  const was = before?.items ?? [];
  const ids = items.map(knownBy);
  const oldIds = was.map(knownBy);
  const now = placesBy(ids);
  const from: (number | undefined)[] = items.map(() => undefined);
  const taken = new Set<number>();
  const match = (j: number, i: number) => {
    from[j] = i;
    taken.add(i);
  };
  // What rows were known by, where one of several so known left.
  const parted = new Set<string>();
  for (const [id, olds] of placesBy(oldIds)) {
    const news = now.get(id) ?? [];
    if (olds.length === 1 && news.length === 1) {
      match(news[0], olds[0]);
      continue;
    }
    const free = [...news];
    const pairs: [number, number][] = [];
    for (const i of olds) {
      const at = free.findIndex((j) => items[j].title === was[i].title);
      if (at >= 0) pairs.push([free.splice(at, 1)[0], i]);
    }
    if (pairs.length === olds.length) pairs.forEach(([j, i]) => match(j, i));
    else if (olds.length > 1) parted.add(id);
  }
  const titles = placesBy(items.map((r) => r.title));
  for (const [title, olds] of placesBy(was.map((r) => r.title))) {
    const news = titles.get(title) ?? [];
    if (olds.length === 1 && news.length === 1 && !taken.has(olds[0]) && from[news[0]] === undefined) match(news[0], olds[0]);
  }
  let next = before?.next ?? 1;
  const keys = from.map((i) => (i === undefined ? `row-${next++}` : before!.keys[i]));
  const closes = from.map((i) => (i === undefined ? 0 : before!.closes[i] + (parted.has(oldIds[i]) ? 1 : 0)));
  return { items, keys, closes, next };
}

/** One button: an action by its key and its values, so a list's rows, each
 *  with its own values, are buttons of their own. */
export function actionId(action: Pick<ContentAction, 'key' | 'with'>): string {
  const names = Object.keys(action.with).sort();
  return `${action.key} ${JSON.stringify(names.map((n) => [n, action.with[n]]))}`;
}

/** The actions a page has under way. */
export interface ActionRuns {
  /** Whether the button of `action` is sent now. */
  busy(action: Pick<ContentAction, 'key' | 'with'>): boolean;
  /**
   * Sends `action` with `send`, and hands `settle` what it came to - unless
   * that button is sent already: then nothing is sent, and false says so.
   */
  run(action: Pick<ContentAction, 'key' | 'with'>, send: () => Promise<ActionOutcome>, settle: (outcome: ActionOutcome) => void): boolean;
  /** The page went: what an action under way comes to settles nothing. The
   *  request is not stopped - it may have reached the addon already. */
  stop(): void;
}

/** The actions of one page; `changed` is called whenever a button starts or
 *  stops resting. */
export function actionRuns(changed: () => void): ActionRuns {
  const sent = new Set<string>();
  let open = true;
  return {
    busy: (action) => sent.has(actionId(action)),
    run(action, send, settle) {
      const id = actionId(action);
      if (!open || sent.has(id)) return false;
      sent.add(id);
      changed();
      const settled = (outcome: ActionOutcome) => {
        sent.delete(id);
        if (!open) return;
        changed();
        settle(outcome);
      };
      send().then(settled, () => settled(outcomeOf(null, null)));
      return true;
    },
    stop() {
      open = false;
      sent.clear();
    },
  };
}

// ─── the focus afterwards ────────────────────────────────────────────────────

/** Where the focus goes: nowhere, the button that sent the action, the
 *  menu of the row at `index`, or the page's heading. */
export type FocusTo = { to: 'stay' } | { to: 'sender' } | { to: 'row'; index: number } | { to: 'heading' };

/** The button that sent an action, as it is once the action came to
 *  something: still on the page, taking the focus, and the place its row
 *  had in its list (null for a page's own button). */
export interface Sender {
  there: boolean;
  enabled: boolean;
  row: number | null;
}

/**
 * Where the focus goes once an action came to something: nowhere, where the
 * person put it somewhere meanwhile; back to the button that sent it - or
 * its row's menu - where that is there and takes the focus again. Where its
 * row went with the action, to the menu of the row now in its place, else
 * of the row before it (`menus`: each row of the list now, whether it has a
 * menu); the page's heading only where no row has one, or a page's own
 * button went. A button that rests takes no focus, so without this a
 * keyboard's person would be left on the page itself.
 */
export function focusAfter(focusLost: boolean, sender: Sender | null, menus: readonly boolean[] = []): FocusTo {
  if (!focusLost) return { to: 'stay' };
  if (!sender) return { to: 'heading' };
  if (sender.there) return sender.enabled ? { to: 'sender' } : { to: 'heading' };
  if (sender.row === null) return { to: 'heading' };
  for (let i = Math.max(0, sender.row); i < menus.length; i++) if (menus[i]) return { to: 'row', index: i };
  for (let i = Math.min(sender.row, menus.length) - 1; i >= 0; i--) if (menus[i]) return { to: 'row', index: i };
  return { to: 'heading' };
}

// ─── the content read again ──────────────────────────────────────────────────

/**
 * What a page shows once its content, read again after an action, came to:
 * the new answer; that the contribution is gone, where the read says so; and
 * otherwise what it showed before - a read again that failed changes nothing
 * on the page.
 */
export function afterReread(before: ContentRead, again: ContentRead): ContentRead {
  if (again.phase === 'answered') return again;
  if (again.phase === 'failed' && again.status === 404) return again;
  return before;
}

// ─── the toasts ──────────────────────────────────────────────────────────────

/** How long a toast stays, and how many show at once (the design system's). */
export const TOAST_MS = 5000;
export const TOASTS_AT_ONCE = 3;

export interface Toast {
  id: number;
  text: string;
}

/** The toasts that show, the newest last; each leaves by itself after five
 *  seconds, and a toast the pointer rests on waits until it leaves. */
export interface Toasts {
  shown(): readonly Toast[];
  subscribe(listener: () => void): () => void;
  show(text: string): void;
  /** The pointer rests on the toast: its time stands still. */
  pause(id: number): void;
  /** The pointer left it: the rest of its time runs on. */
  resume(id: number): void;
  /** Every toast goes now, and none of their timers runs. */
  clear(): void;
}

export function toasts(timers: Timers, now: () => number): Toasts {
  let list: readonly Toast[] = [];
  let next = 1;
  const listeners = new Set<() => void>();
  // Each toast's timer, and the time it has left while it stands still.
  const timer = new Map<number, { handle: unknown; endsAt: number } | { left: number }>();
  const emit = () => listeners.forEach((l) => l());
  const drop = (id: number) => {
    const t = timer.get(id);
    if (t && 'handle' in t) timers.clearTimeout(t.handle);
    timer.delete(id);
    list = list.filter((x) => x.id !== id);
  };
  const arm = (id: number, ms: number) => {
    const handle = timers.setTimeout(() => {
      if (!timer.has(id)) return;
      drop(id);
      emit();
    }, ms);
    timer.set(id, { handle, endsAt: now() + ms });
  };
  return {
    shown: () => list,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    show(text) {
      if (!text) return;
      const id = next++;
      list = [...list, { id, text }];
      while (list.length > TOASTS_AT_ONCE) drop(list[0].id);
      arm(id, TOAST_MS);
      emit();
    },
    pause(id) {
      const t = timer.get(id);
      if (!t || !('handle' in t)) return;
      timers.clearTimeout(t.handle);
      timer.set(id, { left: Math.max(0, t.endsAt - now()) });
    },
    resume(id) {
      const t = timer.get(id);
      if (!t || !('left' in t)) return;
      arm(id, t.left);
    },
    clear() {
      for (const id of [...timer.keys()]) drop(id);
      list = [];
      emit();
    },
  };
}
