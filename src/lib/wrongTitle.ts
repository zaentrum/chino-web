// Wrong movie, wrong show, wrong episode (docs/chino, title actions 6.5.5;
// change 6.C31): the one item of the menu of a title's page and of an episode's
// actions line. Its words, what a press asks, and what the page shows of a
// title, one for everything on the page that shows it. Pure:
// wrongTitle.test.ts runs it under node --test.

export type WrongKind = 'movie' | 'series' | 'episode';

/** What became of the person's word; null: nothing was said. */
export type WrongState = 'reported' | 'corrected' | 'checked' | null;

/** Every word of the item, here alone: the title's kind, the state after it,
 *  and what a press that didn't arrive says. */
export const WRONG_WORDS = {
  movie: 'wrong movie',
  series: 'wrong show',
  episode: 'wrong episode',
  reported: 'reported',
  corrected: 'corrected',
  checked: 'checked',
  notSent: 'not sent',
} as const;

/** The menu's button, and the menu, for screen readers: a title's name, or an
 *  episode's code. */
export const moreFor = (name: string) => `more for ${name}`;

/** A title as it was read: `wrong` as the server said it, and wrongClock()
 *  when it was asked. */
export interface WrongRead {
  wrong?: unknown;
  wrongAskedAt?: number;
}

/** The kind the item names; null for a title that has no such item. */
export function wrongKind(type: string | undefined): WrongKind | null {
  return type === 'movie' || type === 'series' || type === 'episode' ? type : null;
}

/** The item's whole text: "wrong movie", "wrong movie · reported",
 *  "wrong movie · reported · not sent". */
export function wrongItemText(kind: WrongKind, state: WrongState, failed: boolean): string {
  return [WRONG_WORDS[kind], state ? WRONG_WORDS[state] : '', failed ? WRONG_WORDS.notSent : '']
    .filter(Boolean)
    .join(' · ');
}

export type WrongPress = 'PUT' | 'DELETE';

/** A reported title's word is taken back; anything else reports it. */
export const wrongPress = (state: WrongState): WrongPress => (state === 'reported' ? 'DELETE' : 'PUT');

/** `wrong` as the server says it; undefined where it says nothing: the field
 *  is left out, or holds a word this app doesn't know. */
export function readWrong(raw: unknown): WrongState | undefined {
  return raw === null || raw === 'reported' || raw === 'corrected' || raw === 'checked' ? raw : undefined;
}

/** How long a press waits for its answer before it counts as not sent. */
export const WRONG_WAITS_MS = 15_000;

/** Sends a press: the state the server answers, or undefined for a press that
 *  didn't arrive - refused (429 too), not answered, or not readable. Nothing
 *  of it is logged. */
export async function sendWrong(
  fetcher: typeof fetch,
  token: string,
  id: string,
  method: WrongPress,
): Promise<WrongState | undefined> {
  const stop = new AbortController();
  const late = setTimeout(() => stop.abort(), WRONG_WAITS_MS);
  try {
    const res = await fetcher(`/api/v1/items/${encodeURIComponent(id)}/wrong`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      signal: stop.signal,
    });
    if (res.status !== 200) return undefined;
    return readWrong(((await res.json()) as { state?: unknown } | null)?.state);
  } catch {
    return undefined;
  } finally {
    clearTimeout(late);
  }
}

/** What the page shows of one title. */
export interface WrongShown {
  state: WrongState;
  /** The last press didn't arrive. The state is as before it, so the next
   *  press makes the same one again. */
  failed: boolean;
}

interface Title {
  shown: WrongShown;
  /** While a press is on its way: what stands if it doesn't arrive. */
  fallback: { state: WrongState } | null;
  /** wrongClock() once the newest answer came: a read asked before it cannot
   *  know it. */
  takenAt: number;
  listeners: Set<() => void>;
}

const NOTHING: WrongShown = { state: null, failed: false };

/** By item id, for as long as the page lives: a row shut and opened again, or
 *  the same episode shown twice, says the same. */
const titles = new Map<string, Title>();

/** The answers taken on this page, of any title. */
let takes = 0;

/** A read notes this as it is asked (wrongRead). */
export const wrongClock = () => takes;

function titleOf(id: string): Title {
  let t = titles.get(id);
  if (!t) titles.set(id, (t = { shown: NOTHING, fallback: null, takenAt: 0, listeners: new Set() }));
  return t;
}

function show(t: Title, shown: WrongShown) {
  if (shown.state === t.shown.state && shown.failed === t.shown.failed) return;
  t.shown = shown;
  t.listeners.forEach((listener) => listener());
}

/** What the page shows of the title now: the same object until it changes. */
export function wrongShown(id: string): WrongShown {
  return titles.get(id)?.shown ?? NOTHING;
}

export function subscribeWrong(id: string, listener: () => void): () => void {
  const t = titleOf(id);
  t.listeners.add(listener);
  return () => t.listeners.delete(listener);
}

/** A read of the title, asked at `askedAt` (wrongClock), says `raw`. A state
 *  other than the one shown leaves no failed press behind; the same one keeps
 *  "not sent". While a press is on its way it is only kept for its failure. */
export function wrongRead(id: string, raw: unknown, askedAt = Infinity) {
  const state = readWrong(raw);
  if (state === undefined) return;
  const t = titleOf(id);
  if (askedAt < t.takenAt) return;
  if (t.fallback) t.fallback = { state };
  else if (state !== t.shown.state) show(t, { state, failed: false });
}

/**
 * A press on the title's item. It shows what it asks at once and then what the
 * server answers; one that doesn't arrive goes back, says so, and the next
 * press makes it again. One at a time for each title: a press while one is on
 * its way does nothing.
 */
export async function pressWrong(id: string, send: (method: WrongPress) => Promise<WrongState | undefined>) {
  const t = titleOf(id);
  if (t.fallback) return;
  const before = t.shown.state;
  const method = wrongPress(before);
  t.fallback = { state: before };
  show(t, { state: method === 'PUT' ? 'reported' : null, failed: false });
  const answer = await send(method);
  const { state: stands } = t.fallback;
  t.fallback = null;
  if (answer === undefined) {
    // A read meanwhile that says another state has the server's word, and the
    // press is moot.
    show(t, { state: stands, failed: stands === before });
    return;
  }
  t.takenAt = ++takes;
  show(t, { state: answer, failed: false });
}

/** Another account, or signed out (auth/tabAccount.ts): nothing of the one
 *  before is shown any more, and an answer that still comes for them changes
 *  nothing. */
export function forgetWrong() {
  for (const [id, { listeners }] of titles) {
    titles.set(id, { shown: NOTHING, fallback: null, takenAt: 0, listeners });
    listeners.forEach((listener) => listener());
  }
}
