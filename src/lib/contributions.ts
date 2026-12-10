// What the server's addons add to the app (docs/chino, addons in the apps,
// 19.8): the list of the person's contributions, asked of portal-api's
// GET /api/portal/contributions/chino?schema=1, and kept.
//
// Asked only where the server says `features.extensions` in /api/config: a
// server without it is asked nothing. Asked once the person is signed in,
// when the tab is shown again and every five minutes while it is shown
// (hooks/useContributions.ts), with the highest schema the web knows.
//
// The browser keeps the list of the tab's account, by its subject, with its
// tag, in localStorage `chino:contributions:<subject>`: localStorage is the
// server's origin's, so the copy is the server's and the account's. It is
// drawn at once while the list is asked again, with the tag, and a 304
// keeps it; an answer replaces it. One account's copy at a time: keeping
// one drops any other's, so switching to another account drops the list,
// and a sign-out drops it (forget). A tab keeps a copy, or drops one, only
// while the sign-in the browser keeps for all its tabs is the tab's
// account: a tab still holding an account signed out in another tab, or
// left for another account there, writes nothing back. A server that no
// longer offers the list has its copy dropped. Nothing of a contribution's
// content is kept here: a place asks for it when it opens.
//
// While the server can't be reached - a read with no answer - no
// contribution shows; the copy stays for the next answer. A read the server
// answered with an error keeps what shows.
//
// A contribution whose slot or template the web doesn't know is left out
// whole, as is one that isn't a contribution at all; a field the web doesn't
// know is ignored. Of each slot the web shows as many as schema 1 lets all
// addons show together, the first ones of the list (19.3.5). A title and an
// addon's name are plain text, cut at 40 characters, as every text of an
// addon is.
//
// A tab stays with the account it was loaded for (lib/tabAccount.ts): the
// list shown is the one of the tab's bearer's account, and a read goes only
// with a bearer of that account. Pure: contributions.test.ts runs it under
// node --test.

import { slotIconName, type SlotIconName } from './extensions.ts';
import { failureCase, type FailureCase } from './loadFailure.ts';
import { subjectOf } from './streamTokenCache.ts';

/** The highest schema of the section the web knows; the list is asked with it. */
export const CONTRIBUTIONS_SCHEMA = 1;

/** portal-api's list of the person's contributions; a contribution's content
 *  and its actions are under it. */
export const CONTRIBUTIONS_PATH = '/api/portal/contributions/chino';

/** The list's address, asked with the highest schema the web knows. */
export const CONTRIBUTIONS_LIST_URL = `${CONTRIBUTIONS_PATH}?schema=${CONTRIBUTIONS_SCHEMA}`;

/** How often the list is asked again while the tab is shown. */
export const CONTRIBUTIONS_POLL_MS = 5 * 60_000;

/** A stored copy's key is this and the account's subject. */
export const STORED_PREFIX = 'chino:contributions:';

/** The slots of schema 1, and the templates each takes (19.6). */
export type Slot = 'search.group' | 'title.section' | 'page' | 'detail';
export type Template = 'cards' | 'facts' | 'rows' | 'list' | 'detail';

export const SLOT_TEMPLATES: Readonly<Record<Slot, readonly Template[]>> = {
  'search.group': ['cards'],
  'title.section': ['facts', 'cards'],
  page: ['rows', 'list'],
  detail: ['detail'],
};

/** How many of a slot the web shows, of all addons together (19.3.5); a page
 *  for one thing is opened from its own addon's card, and has no such limit. */
export const SLOT_LIMITS: Readonly<Partial<Record<Slot, number>>> = {
  'search.group': 2,
  'title.section': 3,
  page: 4,
};

/** One contribution as the web keeps it. */
export interface Contribution {
  /** The addon's key, as portal-api names it in a contribution's routes. */
  addon: string;
  /** The addon's name, as the portal has it for its app: the heading's first
   *  part. Its key where the list gives none. */
  addonTitle: string;
  key: string;
  slot: Slot;
  template: Template;
  /** The heading's second part; '' for a page for one thing, which is named
   *  by what it shows. */
  title: string;
  /** A page's icon in a menu: a name of the portal's palette, else the puzzle. */
  icon: SlotIconName;
}

/** The list, as it was answered. */
export interface ContributionList {
  schema: number;
  /** When portal-api read it, RFC 3339; '' where it didn't say. */
  readAt: string;
  contributions: Contribution[];
  /** Those left out because they need a newer schema than the web knows. */
  newer: { addon: string; key: string }[];
}

/** An addon's key: a label of the platform's names. */
export const ADDON_KEY = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A contribution's key (19.3.1), and an action's. */
export const CONTRIBUTION_KEY = /^[a-z][a-z0-9-]{0,31}$/;

/** How long a contribution's title is at the most, and its addon's name, as
 *  the web draws them in a heading (19.3.5: a title, 40 characters). */
export const LIST_TITLE_LIMIT = 40;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

// ─── text ────────────────────────────────────────────────────────────────────

/** The mark a text cut at its limit ends with. */
export const CUT = '…';

/** A control character, a bidirectional formatting character, or a line or
 *  paragraph separator: written as a space. */
const NOT_SHOWN = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029]/gu;

/**
 * A text of the server's addons as the web draws it (19.3.3): plain, each
 * character that would steer the text rather than be in it a space, at most
 * `limit` characters with the last of them "…". '' for anything that isn't
 * a string, or says nothing.
 */
export function plainText(v: unknown, limit: number): string {
  if (typeof v !== 'string') return '';
  const s = v.replace(NOT_SHOWN, ' ');
  if (!s.trim()) return '';
  const chars = Array.from(s);
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + CUT : s;
}

function isSlot(v: unknown): v is Slot {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(SLOT_TEMPLATES, v);
}

/** Whether the web draws `template` in `slot`. */
export function drawn(slot: unknown, template: unknown): boolean {
  return isSlot(slot) && (SLOT_TEMPLATES[slot] as readonly unknown[]).includes(template);
}

/**
 * The list in an answer of GET /api/portal/contributions/chino, read
 * defensively; null where the answer is none the web can read: no object, or
 * a schema that isn't one from 1 to the one it asked with. What isn't a
 * contribution the web knows is left out whole: no addon or key of their
 * shapes, a slot or a template it doesn't know, a group, a section or a page
 * without a title, one named twice. Of a slot, as many as the web shows.
 */
export function contributionListOf(raw: unknown, asked: number = CONTRIBUTIONS_SCHEMA): ContributionList | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const doc = raw as { schema?: unknown; readAt?: unknown; contributions?: unknown; newer?: unknown };
  const schema = doc.schema;
  if (typeof schema !== 'number' || !Number.isInteger(schema) || schema < 1 || schema > asked) return null;
  const contributions: Contribution[] = [];
  const seen = new Set<string>();
  const shown = new Map<Slot, number>();
  if (Array.isArray(doc.contributions)) {
    for (const c of doc.contributions as Record<string, unknown>[]) {
      if (!c || typeof c !== 'object') continue;
      const addon = str(c.addon);
      const key = str(c.key);
      if (!ADDON_KEY.test(addon) || !CONTRIBUTION_KEY.test(key)) continue;
      if (!drawn(c.slot, c.template)) continue;
      const slot = c.slot as Slot;
      const title = plainText(c.title, LIST_TITLE_LIMIT).trim();
      if (slot !== 'detail' && !title) continue;
      const id = `${addon}/${key}`;
      if (seen.has(id)) continue;
      const limit = SLOT_LIMITS[slot];
      if (limit !== undefined && (shown.get(slot) ?? 0) >= limit) continue;
      seen.add(id);
      shown.set(slot, (shown.get(slot) ?? 0) + 1);
      contributions.push({
        addon,
        addonTitle: plainText(c.addonTitle, LIST_TITLE_LIMIT).trim() || addon,
        key,
        slot,
        template: c.template as Template,
        title: slot === 'detail' ? '' : title,
        icon: slotIconName(c.icon),
      });
    }
  }
  const newer: ContributionList['newer'] = [];
  if (Array.isArray(doc.newer)) {
    for (const n of doc.newer as Record<string, unknown>[]) {
      if (n && typeof n === 'object' && str(n.addon) && str(n.key)) newer.push({ addon: str(n.addon), key: str(n.key) });
    }
  }
  return { schema, readAt: str(doc.readAt), contributions, newer };
}

/** The contributions to `slot`, in the order the list gives them. */
export function inSlot(list: readonly Contribution[], slot: Slot): Contribution[] {
  return list.filter((c) => c.slot === slot);
}

/** The contribution of `addon` named `key`, of the list the web shows; null
 *  where it has none (19.8: a page is looked up in the connected server's
 *  list alone). */
export function findContribution(list: readonly Contribution[], addon: string, key: string): Contribution | null {
  return list.find((c) => c.addon === addon && c.key === key) ?? null;
}

// ─── keeping ─────────────────────────────────────────────────────────────────

/** What the browser keeps of the list: the answer and its tag. */
export interface StoredList {
  /** The answer's ETag, as it came; '' where it had none. */
  tag: string;
  list: ContributionList;
}

type ListStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & Partial<Pick<Storage, 'length' | 'key'>>;

/** The copy kept for `subject`, null where there is none or it can't be read. */
export function storedList(local: ListStorage | null, subject: string): StoredList | null {
  let raw: string | null = null;
  try {
    raw = local?.getItem(STORED_PREFIX + subject) ?? null;
  } catch {
    return null;
  }
  return parseStored(raw);
}

function parseStored(raw: string | null): StoredList | null {
  if (!raw) return null;
  try {
    const doc = JSON.parse(raw) as { tag?: unknown; list?: unknown };
    const list = contributionListOf(doc.list);
    return list ? { tag: str(doc.tag), list } : null;
  } catch {
    return null;
  }
}

/** The stored copies' keys of every account but `subject`'s. */
function otherCopies(local: ListStorage, subject: string | null): string[] {
  const keys: string[] = [];
  if (typeof local.length !== 'number' || typeof local.key !== 'function') return keys;
  try {
    for (let i = 0; i < local.length; i++) {
      const key = local.key(i);
      if (key !== null && key.startsWith(STORED_PREFIX) && key !== STORED_PREFIX + subject) keys.push(key);
    }
  } catch {
    /* storage off */
  }
  return keys;
}

function keepCopy(local: ListStorage | null, subject: string, copy: StoredList): void {
  if (!local) return;
  try {
    for (const key of otherCopies(local, subject)) local.removeItem(key);
    local.setItem(STORED_PREFIX + subject, JSON.stringify(copy));
  } catch {
    /* storage off, or full: the list is this tab's until it closes */
  }
}

/** The copy of `subject`'s list gone: the account left the browser. */
export function forgetList(local: ListStorage | null, subject: string | null): void {
  if (!subject || !local) return;
  try {
    local.removeItem(STORED_PREFIX + subject);
  } catch {
    /* storage off */
  }
}

// ─── asking ──────────────────────────────────────────────────────────────────

/** What a read of the list came to. A read with no answer at all throws. */
export type ListAnswer =
  | { status: 200; tag: string; body: unknown }
  | { status: 304 }
  | { status: number };

/** The headers of a read of the list: the person's bearer, never in the
 *  address; the tag of the copy, so an unchanged list is a 304; and the
 *  person's languages, which portal-api passes on to the addon. */
export function listHeaders(bearer: string, tag: string | null, languages: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${bearer}` };
  if (tag) headers['If-None-Match'] = tag;
  if (languages) headers['Accept-Language'] = languages;
  return headers;
}

/** What the tab shows of the list, for its account. */
export interface ContributionsState {
  contributions: readonly Contribution[];
  /** When portal-api read the list shown; '' for none. */
  readAt: string;
}

/** What shows where there is nothing to show. */
export const NO_CONTRIBUTIONS: ContributionsState = Object.freeze({ contributions: Object.freeze([]), readAt: '' });

/**
 * What the tab knows of the list for its account: `waiting` until a read of
 * it is answered in this tab, or in another of the browser's; `answered`
 * once one is with the list, an unchanged one or none, after which an error
 * keeps what shows; `off` where the server offers no list. Before then, why
 * it couldn't be read: `unreachable` while the server can't be reached, and
 * the case of the error a read answered with (loadFailure.ts). A page of an
 * addon's own that the list doesn't name is gone only once the list is
 * answered (19.12).
 */
export type ListKnown = 'waiting' | 'answered' | 'off' | FailureCase;

export interface ContributionsParts {
  /** The server says `features.extensions`. */
  offered(): boolean;
  /** The tab's bearer now. */
  bearer(): string | null;
  /** Whether a read with `bearer` may go from this tab: its account's. */
  mayRead(bearer: string): boolean;
  /** The subject of the sign-in the browser keeps for all its tabs now,
   *  null for none. A tab that still holds an account signed out, or
   *  switched, in another tab keeps no copy and drops none. */
  browserSubject(): string | null;
  /** GET /api/portal/contributions/chino?schema=1 with `bearer`, naming the
   *  copy's `tag` where there is one. Throws where nothing answered. */
  fetch(bearer: string, tag: string | null): Promise<ListAnswer>;
  /** localStorage, null where the browser gives none. */
  local: ListStorage | null;
}

export interface ContributionsStore {
  /** The list for the tab's account; the same object while unchanged. */
  state(): ContributionsState;
  subscribe(listener: () => void): () => void;
  /** Asks for the list again; nothing where the server doesn't offer it. */
  read(): Promise<void>;
  /** What the tab knows of the list for its account now. */
  known(): ListKnown;
  /** Whether the sign-in the browser keeps for all its tabs is the tab's
   *  account now. Only then does a read keep a copy, and does a page the tab
   *  loads stay with the account: a page load takes the browser's sign-in. */
  browserIsTab(): boolean;
  /** The account of `subject` left this browser: its list goes, here and kept. */
  forget(subject: string | null): void;
  /** A storage event from another tab of this browser. */
  heard(key: string | null, value: string | null): void;
}

export function contributionsStore(parts: ContributionsParts): ContributionsStore {
  // What the server answered in this tab, per subject.
  const answered = new Map<string, StoredList>();
  // Per subject: the count of the read asked last, which alone keeps what it
  // is answered; and the count at the account's leaving, before which no
  // read keeps anything.
  let asks = 0;
  const lastAsked = new Map<string, number>();
  const leftAt = new Map<string, number>();
  // The server didn't answer the last read: nothing shows until one does.
  let unreachable = false;
  // The subjects whose list was answered in this tab, or heard of from
  // another of the browser's; and why a read failed before one was.
  const settled = new Set<string>();
  const failedAs = new Map<string, FailureCase>();
  const listeners = new Set<() => void>();
  let snapshot: { subject: string | null; list: ContributionList | null; state: ContributionsState } | null = null;
  // The copy last read from the browser, so a render reads it again only
  // where it changed.
  let stored: { subject: string; raw: string | null; copy: StoredList | null } | null = null;

  function mine(): { subject: string; bearer: string } | null {
    const bearer = parts.bearer();
    if (!bearer || !parts.mayRead(bearer)) return null;
    const subject = subjectOf(bearer);
    return subject ? { subject, bearer } : null;
  }

  function storedCopy(subject: string): StoredList | null {
    let raw: string | null = null;
    try {
      raw = parts.local?.getItem(STORED_PREFIX + subject) ?? null;
    } catch {
      raw = null;
    }
    if (stored && stored.subject === subject && stored.raw === raw) return stored.copy;
    const copy = parseStored(raw);
    stored = { subject, raw, copy };
    return copy;
  }

  function copyOf(subject: string): StoredList | null {
    return answered.get(subject) ?? storedCopy(subject);
  }

  /** The browser's sign-in is still the tab's account: only then a read keeps
   *  a copy, or drops one. */
  function browserIs(subject: string): boolean {
    return parts.browserSubject() === subject;
  }

  function shownList(subject: string | null): ContributionList | null {
    if (!subject || !parts.offered() || unreachable) return null;
    return copyOf(subject)?.list ?? null;
  }

  function state(): ContributionsState {
    const subject = mine()?.subject ?? null;
    const list = shownList(subject);
    if (snapshot && snapshot.subject === subject && sameList(snapshot.list, list)) return snapshot.state;
    const next = list ? { contributions: list.contributions, readAt: list.readAt } : NO_CONTRIBUTIONS;
    snapshot = { subject, list, state: next };
    return next;
  }

  function changed(): void {
    listeners.forEach((listener) => listener());
  }

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async read() {
      const me = mine();
      if (!parts.offered()) {
        // A copy kept while the server offered it goes once it doesn't.
        if (me && browserIs(me.subject)) {
          answered.delete(me.subject);
          forgetList(parts.local, me.subject);
        }
        return;
      }
      if (!me || !browserIs(me.subject)) return;
      const { subject, bearer } = me;
      const mineAsk = ++asks;
      lastAsked.set(subject, mineAsk);
      const copy = copyOf(subject);
      let answer: ListAnswer;
      try {
        answer = await parts.fetch(bearer, copy?.tag || null);
      } catch {
        if (lastAsked.get(subject) !== mineAsk) return;
        if (!unreachable) {
          unreachable = true;
          changed();
        }
        return;
      }
      // A later read answers, or the account left meanwhile - here, in another
      // tab, or the tab is leaving it: this one keeps nothing, and drops nothing.
      if (lastAsked.get(subject) !== mineAsk || (leftAt.get(subject) ?? 0) >= mineAsk) return;
      if (!parts.mayRead(bearer) || !browserIs(subject)) return;
      unreachable = false;
      const list = answer.status === 200 && 'body' in answer ? contributionListOf(answer.body) : null;
      if (list || answer.status === 304 || answer.status === 404) {
        settled.add(subject);
        failedAs.delete(subject);
      } else if (!settled.has(subject)) {
        // A body that isn't a list is the server's failure.
        failedAs.set(subject, failureCase(answer.status === 200 ? 0 : answer.status, 'list'));
      }
      if (list && answer.status === 200 && 'tag' in answer) {
        const kept = { tag: answer.tag, list };
        answered.set(subject, kept);
        keepCopy(parts.local, subject, kept);
      } else if (answer.status === 304) {
        // The copy is the list.
        if (copy) answered.set(subject, copy);
      } else if (answer.status === 404) {
        // No list here: a server that serves none, whatever it said.
        answered.delete(subject);
        forgetList(parts.local, subject);
      }
      changed();
    },
    browserIsTab() {
      const me = mine();
      return !!me && browserIs(me.subject);
    },
    known() {
      if (!parts.offered()) return 'off';
      const subject = mine()?.subject ?? null;
      if (!subject) return 'waiting';
      if (unreachable) return 'unreachable';
      if (settled.has(subject)) return 'answered';
      return failedAs.get(subject) ?? 'waiting';
    },
    forget(subject) {
      if (!subject) return;
      answered.delete(subject);
      settled.delete(subject);
      failedAs.delete(subject);
      leftAt.set(subject, ++asks);
      forgetList(parts.local, subject);
      changed();
    },
    heard(key, value) {
      if (key === null) {
        // Another tab cleared the browser's storage.
        answered.clear();
        settled.clear();
        failedAs.clear();
        changed();
        return;
      }
      if (!key.startsWith(STORED_PREFIX)) return;
      const subject = key.slice(STORED_PREFIX.length);
      const copy = parseStored(value);
      if (copy) {
        answered.set(subject, copy);
        settled.add(subject);
        failedAs.delete(subject);
      } else {
        // That account left the browser in another tab.
        answered.delete(subject);
        settled.delete(subject);
        leftAt.set(subject, ++asks);
      }
      changed();
    },
  };
}

function sameList(a: ContributionList | null, b: ContributionList | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.readAt === b.readAt && JSON.stringify(a.contributions) === JSON.stringify(b.contributions);
}
