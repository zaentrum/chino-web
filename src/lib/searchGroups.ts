// An addon's group in search (docs/chino, addons in the apps, 19.5.1): a
// group of its own for each contribution to `search.group`, two at the most,
// after the library's own results - under the titles and cast & crew, and
// where the library found nothing under its "No results", before an addon's
// buttons of the slot `search.empty`.
//
// The group is asked with the words of the library's search, from the second
// character on, a quarter of a second after the last key (wordsPause), and it
// never holds the library's results back: it shows when it is answered. It is
// left out, with its heading, where it holds nothing, where it failed, and
// where it isn't answered within 3 seconds (contributionContent.ts,
// askContent). A screen reader hears it after the library's count: its
// heading and how many it holds, once for the words.
//
// Pure: searchGroups.test.ts runs it under node --test.

import { SLOT_LIMITS, inSlot, type Contribution } from './contributions.ts';
import type { Timers } from './contributionContent.ts';

/** A group is asked from the second character of the words on. */
export const GROUP_FROM_CHARACTERS = 2;

/** How long after the last key a group is asked (19.5.1). */
export const GROUP_AFTER_KEY_MS = 250;

/** The words a group is handed are 200 characters at the most (19.3.2). */
export const SEARCH_WORDS_LIMIT = 200;

/**
 * The words a group is asked with: the words of the library's search, without
 * the spaces around them, the first 200 characters of them; null where they
 * hold fewer than two characters, and nothing is asked.
 */
export function groupWords(query: string): string | null {
  const chars = Array.from(query.trim());
  if (chars.length < GROUP_FROM_CHARACTERS) return null;
  return chars.slice(0, SEARCH_WORDS_LIMIT).join('');
}

/** The groups search shows: the contributions to `search.group`, in the
 *  order of the list, two at the most. */
export function searchGroupsOf(list: readonly Contribution[]): Contribution[] {
  return inSlot(list, 'search.group').slice(0, SLOT_LIMITS['search.group']);
}

/** What a screen reader hears of a group, after the library's count (19.13):
 *  "requests · not in the library, 3 results". */
export function groupSaid(c: Pick<Contribution, 'addonTitle' | 'title'>, count: number): string {
  return `${c.addonTitle} · ${c.title}, ${count} ${count === 1 ? 'result' : 'results'}`;
}

/**
 * What a screen reader hears of the groups once the library's search is
 * done, so after its count: each group that shows, in the order they stand;
 * '' while the library's search is still under way, and where none shows.
 */
export function groupsSaid(groups: readonly { c: Pick<Contribution, 'addonTitle' | 'title'>; count: number }[], libraryDone: boolean): string {
  if (!libraryDone) return '';
  return groups
    .filter((g) => g.count > 0)
    .map((g) => groupSaid(g.c, g.count))
    .join('. ');
}

/** A group's own key: the contribution and the words it is asked with.
 *  Other words are another group, with a count of its own. */
export function groupKey(c: Pick<Contribution, 'addon' | 'key'>, words: string): string {
  return `${c.addon}/${c.key} ${words}`;
}

/** How many cards each group shows, by its key (groupKey). */
export type GroupCounts = Readonly<Record<string, number>>;

/** The counts with group `key`'s set to `count`; the same counts where it
 *  is so already. */
export function counted(counts: GroupCounts, key: string, count: number): GroupCounts {
  return counts[key] === count ? counts : { ...counts, [key]: count };
}

/** The counts without group `key`'s: a group that leaves takes its count
 *  with it, so one that comes back starts from none. */
export function forgotten(counts: GroupCounts, key: string): GroupCounts {
  if (!(key in counts)) return counts;
  const rest: Record<string, number> = { ...counts };
  delete rest[key];
  return rest;
}

/**
 * What a screen reader hears of the groups `groups` for `words`, with the
 * counts the groups gave: only a count of these words' own, so a count
 * given for other words is never said for these; '' until the library's
 * search is done for the words (`done`).
 */
export function saidFor(groups: readonly Contribution[], words: string | null, counts: GroupCounts, done: boolean): string {
  if (words === null) return '';
  return groupsSaid(
    groups.map((c) => ({ c, count: counts[groupKey(c, words)] ?? 0 })),
    done,
  );
}

/**
 * The words the library's search is done for, as the status keeps it: the
 * words once the library's search for them is done, kept while it searches
 * again for the same words - the catalog changed, or "try again" - so the
 * groups aren't said once more; none when the words change, until it is
 * done for the new ones. `before` is what it was.
 */
export function libraryDoneFor(before: string | null, words: string | null, libraryDone: boolean): string | null {
  if (words === null) return null;
  if (libraryDone) return words;
  return before === words ? before : null;
}

/**
 * The words the groups are asked with, as the person types: new words drop
 * the groups of the words before at once - an answer for other words never
 * shows - and are handed over a quarter of a second after the last key, from
 * the second character on. The same words again keep what shows.
 */
export function wordsPause(show: (words: string | null) => void, timers: Timers) {
  let shown: string | null = null;
  let timer: unknown = null;
  const set = (words: string | null) => {
    if (words === shown) return;
    shown = words;
    show(words);
  };
  const stop = () => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
  };
  return {
    typed(query: string) {
      stop();
      const next = groupWords(query);
      if (next === shown) return;
      set(null);
      if (next === null) return;
      timer = timers.setTimeout(() => {
        timer = null;
        set(next);
      }, GROUP_AFTER_KEY_MS);
    },
    stop,
  };
}

// ─── the cards' width ────────────────────────────────────────────────────────

/** The narrowest poster of the library's results on a screen wider than a
 *  phone (SearchPage's grid: minmax(190px, 1fr)). */
export const SEARCH_POSTER_MIN_PX = 190;

/**
 * The width of the library's posters on the search page, in pixels, as its
 * grid lays them out in `width` pixels: two to a line on a phone (`wide`
 * false), else as many of at least 190 pixels as fit; 1rem (`rem` pixels)
 * apart. A group's cards are as wide (19.5.1).
 */
export function searchPosterWidth(width: number, rem: number, wide: boolean): number {
  if (!(width > 0)) return 0;
  if (!wide) return Math.max(0, (width - rem) / 2);
  const n = Math.max(1, Math.floor((width + rem) / (SEARCH_POSTER_MIN_PX + rem)));
  return (width - rem * (n - 1)) / n;
}
