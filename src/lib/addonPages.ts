// An addon's pages, and the way to them (docs/chino, addons in the apps,
// 19.5.3 to 19.5.5): a page of the addon's own - rows of cards, or a list -
// and a page for one thing, inside the frame, each with an address of its
// own; what a card or a row of an addon opens; and the pages in the avatar's
// menu.
//
// The address of a page is /addon/{addon}/{key}: the addon's key and the
// contribution's, as portal-api names them in its routes. A page for one
// thing has the values that opened it in the address's query, by their
// names, in the order of the names, as its content is asked with them
// (contributionContent.ts contentPath): /addon/sample/title?id=3&kind=movie.
// The app never builds an addon's own address: the page names a
// contribution, and portal-api makes the read.
//
// A page is looked up in the list of the person's contributions, of the
// server the app is connected to (19.8): one the list doesn't name, or names
// in a slot of no page, is gone once the list is known - the app goes back
// one step - and a page waits while the list is still asked for.
//
// Pure: addonPages.test.ts runs it under node --test.

import { ADDON_KEY, CONTRIBUTION_KEY, SLOT_LIMITS, inSlot, type Contribution, type ListKnown } from './contributions.ts';
import { CONTENT_LIMITS, VALUE_NAME, valueText, type Card, type CardRow, type Content, type ContentOpen } from './contributionContent.ts';
import { failureReason } from './loadFailure.ts';

// ─── the address of a page ───────────────────────────────────────────────────

/** Where the app's pages of addons are. */
export const ADDON_PAGES = '/addon/';

/** A page of an addon, as its address names it. */
export interface AddonRoute {
  addon: string;
  key: string;
  /** What opened a page for one thing: its values, by their names. */
  values: Readonly<Record<string, string>>;
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * The address of the page of `addon`'s contribution `key`: a page of its
 * own, or a page for one thing with the values that open it, in the order of
 * their names.
 */
export function addonPagePath(addon: string, key: string, values: Readonly<Record<string, string>> = {}): string {
  const path = `${ADDON_PAGES}${encodeURIComponent(addon)}/${encodeURIComponent(key)}`;
  const names = Object.keys(values).sort();
  if (names.length === 0) return path;
  const q = new URLSearchParams();
  for (const name of names) q.append(name, values[name]);
  return `${path}?${q.toString()}`;
}

/**
 * The page an address of the app names, its base taken off: the addon, the
 * contribution and the values in its query; null for an address that names
 * none - another path, a key of no key's shape, a value of no value's shape
 * (a name of a value's, a text of 200 characters at the most with nothing
 * that steers it), a name twice, or more than eight values.
 */
export function addonPageRoute(path: string, search: string): AddonRoute | null {
  const m = path.match(/^\/addon\/([^/]+)\/([^/]+)\/?$/);
  if (!m) return null;
  let addon: string;
  let key: string;
  try {
    addon = decodeURIComponent(m[1]);
    key = decodeURIComponent(m[2]);
  } catch {
    return null;
  }
  if (!ADDON_KEY.test(addon) || !CONTRIBUTION_KEY.test(key)) return null;
  const values: Record<string, string> = {};
  let count = 0;
  for (const [name, value] of new URLSearchParams(search)) {
    if (!VALUE_NAME.test(name) || has(values, name) || !valueText(value)) return null;
    if (++count > CONTENT_LIMITS.values) return null;
    values[name] = value;
  }
  return { addon, key, values };
}

// ─── what a card or a row opens ──────────────────────────────────────────────

/** A library title's page, the app's own. */
export function titlePagePath(id: string): string {
  return `/i/${encodeURIComponent(id)}`;
}

/**
 * Where an open of `addon`'s content leads, as an address of the app: a
 * library title opens the app's own title page; a page for one thing of the
 * same addon its page, with the values the open gives - where the person's
 * list names that page. null where it leads nowhere: a page for one thing
 * the list doesn't name, or names in another slot, opens nothing.
 */
export function openAddress(open: ContentOpen, addon: string, list: readonly Contribution[]): string | null {
  if ('item' in open) return titlePagePath(open.item);
  const page = list.find((c) => c.addon === addon && c.key === open.key);
  if (!page || page.slot !== 'detail') return null;
  return addonPagePath(addon, open.key, open.with);
}

/** A card, its open taken where it leads nowhere. */
function reachableCard(card: Card, leads: (open: ContentOpen) => string | null): Card {
  return card.open && leads(card.open) === null ? { ...card, open: null } : card;
}

function reachableRows(rows: readonly CardRow[], leads: (open: ContentOpen) => string | null): CardRow[] {
  return rows.map((row) => ({ ...row, items: row.items.map((card) => reachableCard(card, leads)) }));
}

/**
 * The content with each open that leads nowhere taken off (openAddress), so
 * that its card or its row is drawn and opens nothing, as one without an
 * open: no button that does nothing.
 */
export function reachableOpens(content: Content, leads: (open: ContentOpen) => string | null): Content {
  switch (content.template) {
    case 'cards':
      return { ...content, items: content.items.map((card) => reachableCard(card, leads)) };
    case 'rows':
      return { ...content, rows: reachableRows(content.rows, leads) };
    case 'list':
      return {
        ...content,
        items: content.items.map((item) => (item.open && leads(item.open) === null ? { ...item, open: null } : item)),
      };
    case 'detail':
      return { ...content, detail: { ...content.detail, sections: reachableRows(content.detail.sections, leads) } };
    case 'facts':
      return content;
  }
}

// ─── a page, looked up ───────────────────────────────────────────────────────

/** The slots whose contributions are pages: an addon's own, and a page for
 *  one thing. */
export const PAGE_SLOTS: readonly Contribution['slot'][] = ['page', 'detail'];

/** What the page of a route shows, by the list. */
export type PageLookup =
  /** The list names it: the page, with what it is handed. */
  | { shows: 'page'; contribution: Contribution; values: Readonly<Record<string, string>> }
  /** The list is still asked for: nothing for 0.4 seconds, then blocks. */
  | { shows: 'waiting' }
  /** The list couldn't be read, and the tab knows none: why, in chapter
   *  17's sentence, and "try again". */
  | { shows: 'failed'; reason: string }
  /** The list is known and doesn't name it: the app goes back one step. */
  | { shows: 'gone' };

/**
 * What the page of `route` shows, by the person's list and what the tab
 * knows of it. A page of the addon's own is handed nothing (19.3.2); a page
 * for one thing the values in its address.
 */
export function pageLookup(list: readonly Contribution[], route: AddonRoute, known: ListKnown): PageLookup {
  const c = list.find((x) => x.addon === route.addon && x.key === route.key);
  if (c && PAGE_SLOTS.includes(c.slot)) {
    return { shows: 'page', contribution: c, values: c.slot === 'detail' ? route.values : {} };
  }
  if (c) return { shows: 'gone' };
  if (known === 'waiting') return { shows: 'waiting' };
  if (known === 'answered' || known === 'off') return { shows: 'gone' };
  return { shows: 'failed', reason: failureReason(known) };
}

// ─── back ────────────────────────────────────────────────────────────────────
//
// Every page of the app is a document of its own, and a page opens an
// addon's page by going to its address. Back from it - the phone's back
// arrow, or the page gone - goes one step back where the entry before it is
// a page of the app; else home, in place of the page's entry, so the
// browser's back from there doesn't open it again. history.length can't say
// which: it counts entries after this one, and pages of other sites. So the
// page's entry keeps how it was reached, in its history.state, written the
// first time it shows - from the page the browser came from - and read
// again after a reload, a step back to it, or a page of the app coming back
// to it. Whatever is in doubt counts as not reached from the app.

/** The name in an entry's history.state that says whether the page was
 *  reached from a page of the app. */
export const REACHED_FROM_APP = 'chinoFromApp';

/** What a page's entry says of the way it was reached. */
export interface PageEntry {
  /** The entry's history.state. */
  state: unknown;
  /** The page the browser came from (document.referrer); '' for none. */
  referrer: string;
  /** The page's address (location.href). */
  here: string;
  /** The app's base path without its last slash: '' at a site's root. */
  base: string;
  /** The path the document was loaded at. Another than the page's: the
   *  app put the page there itself, as after a sign-in's return. */
  loadedAt: string;
  /** How the document was loaded ("navigate", "reload", "back_forward");
   *  null where the browser doesn't say. */
  navigation: string | null;
  /** The entries in the browser's history (history.length). */
  entries: number;
}

function kept(state: unknown): boolean | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const v = (state as Record<string, unknown>)[REACHED_FROM_APP];
  return typeof v === 'boolean' ? v : null;
}

function urlOf(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/**
 * Whether the entry before the page's is a page of the app: as its entry
 * keeps it, where it does; else whether the browser came from a page of the
 * app to this address, in a document loaded for it, with an entry before
 * it. Not in a tab or a window it opened in, after a link of another site,
 * a reload or a step back to an entry that keeps nothing, or where the app
 * put the page in a document loaded for another address.
 */
export function reachedFromApp(e: PageEntry): boolean {
  const said = kept(e.state);
  if (said !== null) return said;
  if (e.navigation === 'reload' || e.navigation === 'back_forward' || e.entries <= 1) return false;
  const here = urlOf(e.here);
  const from = urlOf(e.referrer);
  if (!here || !from || from.origin !== here.origin || e.loadedAt !== here.pathname) return false;
  return !e.base || from.pathname === e.base || from.pathname.startsWith(`${e.base}/`);
}

/** The entry's state, to keep how the page was reached with the rest of it;
 *  null where it keeps that already, so it is written once. */
export function markedEntry(e: PageEntry): Record<string, unknown> | null {
  if (kept(e.state) !== null) return null;
  const rest = e.state && typeof e.state === 'object' && !Array.isArray(e.state) ? (e.state as Record<string, unknown>) : {};
  return { ...rest, [REACHED_FROM_APP]: reachedFromApp(e) };
}

/** Where back goes from a page, or from one that is gone: one step back,
 *  where the entry before it is a page of the app; else home, in place of
 *  the page's entry. */
export function backStep(e: PageEntry): 'back' | 'home' {
  return reachedFromApp(e) ? 'back' : 'home';
}

// ─── in the frame ────────────────────────────────────────────────────────────

/** While a page of the frame shows, no view of the rail or the tabs is
 *  current, as on a title's page. */
export const NO_VIEW = '';

/** The page the frame shows: the page, until a view of the rail or a tab is
 *  chosen - then neither it nor what it shows over the frame, its toasts. */
export function framePage<T>(page: T | null | undefined, section: string): T | null {
  return page && section === NO_VIEW ? page : null;
}

// ─── the avatar's menu ───────────────────────────────────────────────────────

/** The pages in the avatar's menu: the contributions to `page`, in the
 *  order of the list, four at the most (19.5.5). */
export function pagesInMenu(list: readonly Contribution[]): Contribution[] {
  return inSlot(list, 'page').slice(0, SLOT_LIMITS.page);
}

/** A page's item in the avatar's menu, as a screen reader hears it: its
 *  title, then the addon's name - "discover · requests" (19.13). */
export function menuItemName(c: Pick<Contribution, 'title' | 'addonTitle'>): string {
  return `${c.title} · ${c.addonTitle}`;
}

/** What names a page in the bar a phone shows in place of its own: the
 *  addon's name and the page's title, "requests · discover"; a page for one
 *  thing the addon's name alone, "requests", its title '' (19.5.3, 19.5.4,
 *  19.13). Where the bar is too narrow the addon's name is cut first. */
export function barName(c: Pick<Contribution, 'slot' | 'title' | 'addonTitle'>): { addon: string; title: string } {
  return { addon: c.addonTitle, title: c.slot === 'detail' ? '' : c.title };
}
