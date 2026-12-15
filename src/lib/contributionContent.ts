// What a contribution shows (docs/chino, addons in the apps, 19.6 and 19.12):
// its content, asked of portal-api's
// GET /api/portal/contributions/chino/{addon}/{key} when the place that shows
// it opens, read for one of the five templates, and the state the place is in.
//
// portal-api prepares the content: it makes the declared read at the addon
// and maps the answer onto the template's fields, every text plain and cut to
// its field's limit. The web reads it again as if it hadn't. Each text is a
// string or nothing; a control character and a bidirectional formatting
// character are a space; a text longer than its field's limit is cut with
// "…"; an app draws every text as text, never as markup (React writes it so).
// A field the web doesn't know is ignored, a value of the wrong kind is left
// out, and what is left out has no room kept for it.
//
// A picture comes from one address alone: the one portal-api sealed for the
// addon, /api/portal/contributions/chino/{addon}/pictures/{seal}, on the
// server's own origin. Any other a content names - another host, another
// path, a data: or javascript: address - is no picture, and the card draws
// the stand-in for a title without artwork, as it does for one that doesn't
// load.
//
// Pure: contributionContent.test.ts runs it under node --test, on the answers
// recorded from portal-api and the sample addon (harness/recorded/).

import { CONTRIBUTIONS_PATH, CONTRIBUTION_KEY, plainText, type Contribution } from './contributions.ts';
import { failureReason } from './loadFailure.ts';
import { AGE_AS_DAY_FROM, ageText } from './notices.ts';
import { progressOf, wholeCount, type Progress } from './contributionProgress.ts';

/** The label of the count of how many more asked, on a list's row. */
export const MORE_LABEL = 'more';

// ─── the limits ──────────────────────────────────────────────────────────────

/** The limits of a content's values, as schema 1 sets them (19.3.5) and
 *  portal-api holds an answer to: so many of each, so many characters of
 *  each text. */
export const CONTENT_LIMITS = {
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
} as const;

// Every text of a content is plain, as the list's are (lib/contributions.ts).
export { CUT, plainText } from './contributions.ts';

// ─── what a content holds ────────────────────────────────────────────────────

/** A badge's tone, of the design system's: anything else is neutral. */
export type Tone = 'neutral' | 'blue' | 'green' | 'amber';
const TONES: readonly Tone[] = ['neutral', 'blue', 'green', 'amber'];

/** A status's state, of the design system's: anything else is neutral. */
export type State = 'neutral' | 'information' | 'success' | 'warning' | 'error';
const STATES: readonly State[] = ['neutral', 'information', 'success', 'warning', 'error'];

/** What a card or a row opens: a library title, by its catalog id - the
 *  app's own title page - or a page for one thing of the same addon, by its
 *  key, with the values it takes. Where it leads is the slot's to say. */
export type ContentOpen = { item: string } | { key: string; with: Record<string, string> };

export interface Badge {
  text: string;
  tone: Tone;
}

export interface Status {
  text: string;
  state: State;
}

export interface Card {
  title: string;
  line: string;
  /** The sealed address, or '' for the stand-in. */
  picture: string;
  badge: Badge | null;
  open: ContentOpen | null;
}

/** A fact: a label, and a text or a time (RFC 3339). */
export interface Fact {
  label: string;
  text: string;
  time: string;
}

/** An action, as the content offers it: running it is the slot's. */
export interface ContentAction {
  key: string;
  label: string;
  /** The values its call takes, sent back as they were given: each a text or
   *  a whole number. */
  with: Record<string, string | number>;
  danger: boolean;
  /** The question asked first; '' for none. */
  confirm: string;
}

/** A titled row of cards: a page's row, or a section of a page for one thing. */
export interface CardRow {
  title: string;
  items: Card[];
}

export interface ListItem {
  title: string;
  line: string;
  note: string;
  /** How many more people asked, beside the note's names: a whole number, 0
   *  kept; null where the answer has none (only an admin's has it). */
  more: number | null;
  picture: string;
  status: Status | null;
  /** RFC 3339; '' for none. */
  time: string;
  /** How far it is on its way, under the row's lines (19.C21); null for none. */
  progress: Progress | null;
  open: ContentOpen | null;
  actions: ContentAction[];
}

export interface Detail {
  title: string;
  picture: string;
  facts: Fact[];
  text: string;
  status: Status | null;
  /** How far it is on its way, under the status (19.C21); null for none. */
  progress: Progress | null;
  actions: ContentAction[];
  sections: CardRow[];
}

/** A content, one of the five templates. `empty` is the addon's sentence for
 *  nothing in it, '' where it declares none. */
export type Content =
  | { template: 'cards'; items: Card[] }
  | { template: 'facts'; facts: Fact[] }
  | { template: 'rows'; rows: CardRow[]; empty: string }
  | { template: 'list'; items: ListItem[]; empty: string }
  | { template: 'detail'; detail: Detail };

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A value's name in an open's or an action's with (19.3.2). */
export const VALUE_NAME = /^[a-z][A-Za-z0-9]*$/;

/** A library title's catalog id, as an open names it: what the app's own
 *  title page takes. */
const CATALOG_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,254}$/;

/** What a value sent back holds no character of: a control character, a
 *  bidirectional formatting character, a line or paragraph separator. */
const NOT_IN_VALUE = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029]/u;

/** A text value an open or an action gives: at most 200 characters, none of
 *  them one that steers the text. */
export function valueText(v: unknown): v is string {
  return typeof v === 'string' && Array.from(v).length <= CONTENT_LIMITS.value && !NOT_IN_VALUE.test(v);
}

/**
 * The values of an open's or an action's `with`, where they are of the shape
 * the chapter allows: at most eight (19.3.5), each named as a value is, and
 * each a text - or, for an action, a whole number. null where one isn't: the
 * entry they belong to is left out.
 */
function valuesOf(v: unknown, numbers: boolean): Record<string, string | number> | null {
  if (v === undefined) return {};
  if (!isObj(v)) return null;
  const entries = Object.entries(v);
  if (entries.length > CONTENT_LIMITS.values) return null;
  const values: Record<string, string | number> = {};
  for (const [name, value] of entries) {
    if (!VALUE_NAME.test(name)) return null;
    if (valueText(value) || (numbers && Number.isSafeInteger(value))) values[name] = value as string | number;
    else return null;
  }
  return values;
}

/** The address of an addon's pictures, under portal-api's content route. */
export function picturesPath(addon: string): string {
  return `${CONTRIBUTIONS_PATH}/${encodeURIComponent(addon)}/pictures/`;
}

/** A seal portal-api writes: its version, a dot, and base64url - never a
 *  dot segment, never empty. */
const SEAL = /^s[1-9][0-9]{0,3}\.[A-Za-z0-9_-]{1,4096}$/;

/**
 * A content's picture, where it is one the web may fetch: the address
 * portal-api sealed for `addon`, on the server's own origin, and nothing
 * else; '' otherwise, which draws the stand-in.
 */
export function pictureOf(v: unknown, addon: string): string {
  if (typeof v !== 'string') return '';
  const under = picturesPath(addon);
  if (!v.startsWith(under)) return '';
  return SEAL.test(v.slice(under.length)) ? v : '';
}

/** No open: a card or a row that opens nothing. */
const OPENS_NOTHING = null;
/** An open of no shape the chapter allows: its card or row is left out. */
const NO_SUCH_OPEN = false;

/**
 * What a card or a row opens: a library title by its catalog id, or a page
 * for one thing of the same addon by its key with its values as text.
 * Nothing where it names none; `NO_SUCH_OPEN` where it names one of no shape
 * the chapter allows, which leaves its card or row out - it would become an
 * address.
 */
function openOf(v: unknown): ContentOpen | typeof OPENS_NOTHING | typeof NO_SUCH_OPEN {
  if (v === undefined || v === null) return OPENS_NOTHING;
  if (!isObj(v)) return NO_SUCH_OPEN;
  if ('item' in v) return typeof v.item === 'string' && CATALOG_ID.test(v.item) ? { item: v.item } : NO_SUCH_OPEN;
  if (typeof v.key !== 'string' || !CONTRIBUTION_KEY.test(v.key) || !isObj(v.with)) return NO_SUCH_OPEN;
  const values = valuesOf(v.with, false);
  return values ? { key: v.key, with: values as Record<string, string> } : NO_SUCH_OPEN;
}

/** An open that names a page for one thing: its key and its values. */
export type PageOpen = Extract<ContentOpen, { key: string }>;

/**
 * The page for one thing an open names, read as a card's open is (openOf),
 * so that its values reach a page's address bounded as a card's do; null
 * where it names none, or none of a shape the chapter allows. A
 * notification's open is read so (19.5.6).
 */
export function pageOpenOf(v: unknown): PageOpen | null {
  const open = openOf(v);
  return open && 'key' in open ? open : null;
}

function badgeOf(v: unknown): Badge | null {
  if (!isObj(v)) return null;
  const text = plainText(v.text, CONTENT_LIMITS.badge);
  if (!text) return null;
  return { text, tone: TONES.includes(v.tone as Tone) ? (v.tone as Tone) : 'neutral' };
}

function statusOf(v: unknown): Status | null {
  if (!isObj(v)) return null;
  const text = plainText(v.text, CONTENT_LIMITS.status);
  if (!text) return null;
  return { text, state: STATES.includes(v.state as State) ? (v.state as State) : 'neutral' };
}

/** A time a content gives: RFC 3339 the web can read, else ''. */
function timeOf(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return '';
  return Number.isNaN(Date.parse(v)) ? '' : v;
}

/** A card; null for one without a title, which nothing could name, or with
 *  an open of no shape the chapter allows. */
function cardOf(v: unknown, addon: string): Card | null {
  if (!isObj(v)) return null;
  const title = plainText(v.title, CONTENT_LIMITS.cardTitle);
  const open = openOf(v.open);
  if (!title || open === NO_SUCH_OPEN) return null;
  return {
    title,
    line: plainText(v.line, CONTENT_LIMITS.cardLine),
    picture: pictureOf(v.picture, addon),
    badge: badgeOf(v.badge),
    open,
  };
}

function cardsOf(v: unknown, addon: string): Card[] {
  const out: Card[] = [];
  for (const raw of arr(v)) {
    if (out.length === CONTENT_LIMITS.cards) break;
    const card = cardOf(raw, addon);
    if (card) out.push(card);
  }
  return out;
}

/** Titled rows of cards; a row with no card in it is left out, with its title. */
function cardRowsOf(v: unknown, addon: string, most: number): CardRow[] {
  const out: CardRow[] = [];
  for (const raw of arr(v)) {
    if (out.length === most) break;
    if (!isObj(raw)) continue;
    const items = cardsOf(raw.items, addon);
    if (items.length === 0) continue;
    out.push({ title: plainText(raw.title, CONTENT_LIMITS.rowTitle), items });
  }
  return out;
}

/** The facts: each a label and a text or a time; one without is left out. */
function factsOf(v: unknown, textLimit: number): Fact[] {
  const out: Fact[] = [];
  for (const raw of arr(v)) {
    if (out.length === CONTENT_LIMITS.facts) break;
    if (!isObj(raw)) continue;
    const label = plainText(raw.label, CONTENT_LIMITS.factLabel);
    const text = plainText(raw.text, textLimit);
    const time = text ? '' : timeOf(raw.time);
    if (!label || (!text && !time)) continue;
    out.push({ label, text, time });
  }
  return out;
}

/** The actions: each with its key, its label and its values; one without a
 *  label is left out, as a button nothing names, as is one whose values are
 *  of no shape the chapter allows, and one whose key an action before it has. */
function actionsOf(v: unknown): ContentAction[] {
  const out: ContentAction[] = [];
  for (const raw of arr(v)) {
    if (out.length === CONTENT_LIMITS.actions) break;
    if (!isObj(raw) || typeof raw.key !== 'string' || !CONTRIBUTION_KEY.test(raw.key)) continue;
    if (out.some((a) => a.key === raw.key)) continue;
    const label = plainText(raw.label, CONTENT_LIMITS.actionLabel);
    if (!label) continue;
    const values = valuesOf(raw.with, true);
    if (!values) continue;
    out.push({
      key: raw.key,
      label,
      with: values,
      danger: raw.danger === true,
      confirm: plainText(raw.confirm, CONTENT_LIMITS.actionAsk),
    });
  }
  return out;
}

function listItemOf(v: unknown, addon: string): ListItem | null {
  if (!isObj(v)) return null;
  const title = plainText(v.title, CONTENT_LIMITS.itemTitle);
  const open = openOf(v.open);
  if (!title || open === NO_SUCH_OPEN) return null;
  return {
    title,
    line: plainText(v.line, CONTENT_LIMITS.itemLine),
    note: plainText(v.note, CONTENT_LIMITS.itemNote),
    more: wholeCount(v.more),
    picture: pictureOf(v.picture, addon),
    status: statusOf(v.status),
    time: timeOf(v.time),
    progress: progressOf(v.progress),
    open,
    actions: actionsOf(v.actions),
  };
}

/**
 * The content of an answer of GET /api/portal/contributions/chino/{addon}/{key}
 * for `c`, read defensively; null where it is none the web can draw: no
 * object, another addon's or another contribution's, or another template
 * than the list said - never half drawn.
 */
export function contentOf(raw: unknown, c: Pick<Contribution, 'addon' | 'key' | 'template'>): Content | null {
  if (!isObj(raw) || raw.template !== c.template || raw.addon !== c.addon || raw.key !== c.key) return null;
  switch (c.template) {
    case 'cards':
      return { template: 'cards', items: cardsOf(raw.items, c.addon) };
    case 'facts':
      return { template: 'facts', facts: factsOf(raw.facts, CONTENT_LIMITS.factText) };
    case 'rows':
      return {
        template: 'rows',
        rows: cardRowsOf(raw.rows, c.addon, CONTENT_LIMITS.pageRows),
        empty: plainText(raw.empty, CONTENT_LIMITS.empty),
      };
    case 'list': {
      const items: ListItem[] = [];
      for (const row of arr(raw.items)) {
        if (items.length === CONTENT_LIMITS.listRows) break;
        const item = listItemOf(row, c.addon);
        if (item) items.push(item);
      }
      return { template: 'list', items, empty: plainText(raw.empty, CONTENT_LIMITS.empty) };
    }
    case 'detail':
      return {
        template: 'detail',
        detail: {
          title: plainText(raw.title, CONTENT_LIMITS.detailTitle),
          picture: pictureOf(raw.picture, c.addon),
          facts: factsOf(raw.facts, CONTENT_LIMITS.detailFact),
          text: plainText(raw.text, CONTENT_LIMITS.detailText),
          status: statusOf(raw.status),
          progress: progressOf(raw.progress),
          actions: actionsOf(raw.actions),
          sections: cardRowsOf(raw.sections, c.addon, CONTENT_LIMITS.sections),
        },
      };
  }
  return null;
}

/** Whether a content has nothing in it to draw: a group's or a section's
 *  cards or facts, a list's rows, every row of a page. A page for one thing
 *  is never empty: it is drawn with what it has. */
export function isEmpty(content: Content): boolean {
  switch (content.template) {
    case 'cards':
    case 'list':
      return content.items.length === 0;
    case 'facts':
      return content.facts.length === 0;
    case 'rows':
      return content.rows.length === 0;
    case 'detail':
      return false;
  }
}

// ─── asking ──────────────────────────────────────────────────────────────────

/**
 * The address of a contribution's content, with the values its place hands
 * over in the query: the words typed (`words`) for a group in search, the
 * library title's catalog id (`title`) for a section on its page, the values
 * an open names for a page for one thing, nothing for a page. Never a path
 * of the addon's own: portal-api's route alone.
 */
export function contentPath(c: Pick<Contribution, 'addon' | 'key'>, values: Readonly<Record<string, string>> = {}): string {
  const path = `${CONTRIBUTIONS_PATH}/${encodeURIComponent(c.addon)}/${encodeURIComponent(c.key)}`;
  const names = Object.keys(values).sort();
  if (names.length === 0) return path;
  const q = new URLSearchParams();
  for (const name of names) q.append(name, values[name]);
  return `${path}?${q.toString()}`;
}

/** The headers of a read of a content: the person's bearer, never in the
 *  address, and the person's languages, which portal-api passes on. */
export function contentHeaders(bearer: string, languages: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${bearer}` };
  if (languages) headers['Accept-Language'] = languages;
  return headers;
}

/** A fetch as a read of a content needs it: the browser's, or a test's. */
export type ContentFetch = (
  path: string,
  init: { headers: Record<string, string>; signal?: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

/**
 * Reads a contribution's content at portal-api: what it came to. A read
 * nothing answered is failed without a status; an answer that isn't 200, or
 * whose body isn't a content of the contribution's template, is failed with
 * its status (0 for a body the web can't read or draw).
 */
export async function readContent(
  fetchContent: ContentFetch,
  c: Pick<Contribution, 'addon' | 'key' | 'template'>,
  values: Readonly<Record<string, string>>,
  bearer: string,
  languages: string,
  signal?: AbortSignal,
): Promise<ContentRead> {
  let answer: Awaited<ReturnType<ContentFetch>>;
  try {
    answer = await fetchContent(contentPath(c, values), { headers: contentHeaders(bearer, languages), signal });
  } catch {
    return { phase: 'failed', status: null };
  }
  if (answer.status !== 200) return { phase: 'failed', status: answer.status };
  let body: unknown;
  try {
    body = await answer.json();
  } catch {
    return { phase: 'failed', status: 0 };
  }
  const content = contentOf(body, c);
  return content ? { phase: 'answered', content } : { phase: 'failed', status: 0 };
}

// ─── the states of a place (19.12) ───────────────────────────────────────────

/** Where a content shows: a group in search or a section on a title's page,
 *  which show nothing until they have something; or a page - one of the
 *  addon's own, or a page for one thing - which shows every state. */
export type Place = 'group' | 'section' | 'page';

/** What a read came to. `status` is null where nothing answered. */
export type ContentRead =
  | { phase: 'loading' }
  | { phase: 'answered'; content: Content }
  | { phase: 'failed'; status: number | null };

/** What a place shows. */
export type Shown =
  /** Nothing: a group or a section loading, empty or failed; a page in its
   *  first 0.4 seconds. */
  | { shows: 'nothing' }
  /** Grey blocks in the shape of what loads: a page after 0.4 seconds. */
  | { shows: 'blocks' }
  | { shows: 'content'; content: Content }
  /** A list with nothing in it, or a page all of whose rows are left out:
   *  "nothing here yet", and the addon's sentence where it declares one. */
  | { shows: 'empty'; sentence: string }
  /** A page that couldn't load: "couldn't load this page", the reason, and
   *  "try again". */
  | { shows: 'failed'; reason: string }
  /** The server says the contribution is no longer there for the person:
   *  the page goes back one step (the slot's). */
  | { shows: 'gone' };

/** How long a page shows nothing before its blocks. */
export const BLOCKS_AFTER_MS = 400;

/** "nothing here yet": a list, or a page, with nothing in it. */
export const NOTHING_HERE_YET = 'nothing here yet';

/** "couldn't load this page". */
export const COULDNT_LOAD_PAGE = "couldn't load this page";

/** The sentence that names the addon: "requests didn't answer." */
export function didntAnswer(addonTitle: string): string {
  return `${addonTitle} didn't answer.`;
}

/**
 * Why a page couldn't load: where nothing answered, the sentence of chapter
 * 17 for a server that can't be reached; where portal-api answered with a
 * refusal, or with a content the web can't draw, the sentence that names
 * the addon.
 */
export function failedReason(status: number | null, addonTitle: string): string {
  return status === null ? failureReason('unreachable') : didntAnswer(addonTitle);
}

/**
 * What a place shows for a read, 19.12's table: a group and a section show
 * their content and nothing else; a page shows nothing for its first 0.4
 * seconds (`waited` false), then blocks, then its content, its empty state,
 * or that it couldn't load. A 404 is the contribution gone for the person -
 * switched off, removed, or the title it was asked for not there.
 */
export function shownFor(place: Place, read: ContentRead, addonTitle: string, waited: boolean): Shown {
  if (read.phase === 'loading') return place === 'page' && waited ? { shows: 'blocks' } : { shows: 'nothing' };
  if (read.phase === 'failed') {
    if (place !== 'page') return { shows: 'nothing' };
    if (read.status === 404) return { shows: 'gone' };
    return { shows: 'failed', reason: failedReason(read.status, addonTitle) };
  }
  if (isEmpty(read.content)) {
    if (place !== 'page') return { shows: 'nothing' };
    const empty = read.content.template === 'list' || read.content.template === 'rows' ? read.content.empty : '';
    return { shows: 'empty', sentence: empty };
  }
  return { shows: 'content', content: read.content };
}

/** How many cards a place shows: those of its content where it shows a row
 *  of them, else 0 - while it waits, and where it is left out. */
export function cardsShown(shown: Shown): number {
  return shown.shows === 'content' && shown.content.template === 'cards' ? shown.content.items.length : 0;
}

// ─── asked, within a time ────────────────────────────────────────────────────

/** How long a group in search waits for its answer before it is left out
 *  (19.5.1). */
export const GROUP_WITHIN_MS = 3000;

/** How long a place waits for its content before it leaves it out: a group
 *  in search 3 seconds; a section and a page as long as portal-api's own
 *  bound of a read lets it take (19.4.7). */
export function answerWithin(place: Place): number | null {
  return place === 'group' ? GROUP_WITHIN_MS : null;
}

/** A read not answered within its place's time: failed, as portal-api says
 *  of a read that took longer than its bound (504). */
export const NOT_ANSWERED_IN_TIME: ContentRead = Object.freeze({ phase: 'failed', status: 504 });

/** The timers a place waits on: the browser's, or a test's. */
export interface Timers {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
}

/**
 * Runs `run` once `ms` have passed - a page's blocks after its first 0.4
 * seconds - unless the function it returns stopped it first: a page that
 * went, or is waited for no longer, shows nothing after it.
 */
export function blocksAfter(timers: Timers, ms: number, run: () => void): () => void {
  let open = true;
  const timer = timers.setTimeout(() => {
    if (open) run();
  }, ms);
  return () => {
    open = false;
    timers.clearTimeout(timer);
  };
}

/**
 * Asks portal-api for what a place shows of contribution `c` with `values`
 * (readContent), and settles the place once with what the read came to: its
 * answer; or, for a group in search not answered within 3 seconds, not
 * answered in time - the read stopped, and an answer after it ignored. The
 * function it returns stops the read where the place no longer has these
 * values or is gone: nothing answered after it settles the place.
 */
export function askContent(
  fetchContent: ContentFetch,
  c: Pick<Contribution, 'addon' | 'key' | 'template'>,
  values: Readonly<Record<string, string>>,
  place: Place,
  bearer: string,
  languages: string,
  timers: Timers,
  settle: (read: ContentRead) => void,
): () => void {
  const ctl = new AbortController();
  let open = true;
  const within = answerWithin(place);
  const late =
    within === null
      ? null
      : timers.setTimeout(() => {
          if (!open) return;
          open = false;
          ctl.abort();
          settle(NOT_ANSWERED_IN_TIME);
        }, within);
  const disarm = () => {
    if (late !== null) timers.clearTimeout(late);
  };
  void readContent(fetchContent, c, values, bearer, languages, ctl.signal).then((read) => {
    if (!open) return;
    disarm();
    settle(read);
  });
  return () => {
    open = false;
    disarm();
    ctl.abort();
  };
}

// ─── times ───────────────────────────────────────────────────────────────────


/** A day, in the person's language: "28 Oct", "Oct 28"; with its year where
 *  it isn't this one. '' for a time that isn't one. */
export function dayText(time: string, now: number, locale: string | undefined): string {
  const t = Date.parse(time);
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  try {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(d);
  } catch {
    return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(d);
  }
}

/** How long ago, short, as the bell has it (notices.ts ageText) - now, 5m,
 *  3h, 2d - and from a week on its day, in the person's language (dayText).
 *  A list's row says it beside its status. */
export function agoText(time: string, now: number, locale: string | undefined): string {
  const t = Date.parse(time);
  if (Number.isNaN(t)) return '';
  return now - t < AGE_AS_DAY_FROM ? ageText(time, now) : dayText(time, now, locale);
}
