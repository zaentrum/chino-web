// What the server's addons add to the app, as settings name it (docs/chino,
// addons in the apps, 19.10 and figure 19.21): a group **addons**, there
// while the server has a contribution for the person, with each addon by its
// name and what it adds, in the app's own words (19.13). It is read off the
// list the tab shows for its account (contributions.ts), the one the search
// page, a title's page and the avatar's menu draw from, so it names what the
// app shows and nothing else. Pure: serverAdds.test.ts runs it under
// node --test.

import type { Contribution, Slot } from './contributions.ts';

/** The group's sentence, under its heading **addons** (19.13). */
export const ADDONS_SENTENCE = 'What the people who run this server added to the app.';

/** What an addon can add, in the app's own words, in the order 19.13 gives
 *  them: a group in search, a section on a title's page, its pages. */
export const ADDS = ['search', "a title's page", 'pages'] as const;
export type Adds = (typeof ADDS)[number];

/** Where a contribution shows, in those words: a page of the addon's own and
 *  a page for one thing are both its pages. */
const ADDS_IN: Readonly<Record<Slot, Adds>> = {
  'search.group': 'search',
  'title.section': "a title's page",
  page: 'pages',
  detail: 'pages',
};

/** An addon's row in the group: its name, and what it adds. */
export interface AddonAdds {
  /** The addon's key, which tells two addons of one name apart. */
  addon: string;
  /** Its name, as the list gives it: plain text, shown as text. */
  name: string;
  /** What it adds, each once, in the order of ADDS. */
  adds: readonly Adds[];
}

/**
 * The group's rows for the person's list: each addon the list names, in the
 * order it first names them, with what it adds; null where the list names no
 * contribution - the server offers none, none is approved for the person, or
 * every one is switched off - and settings have no group (19.12).
 */
export function addonsGroup(list: readonly Contribution[]): AddonAdds[] | null {
  const rows = new Map<string, { name: string; adds: Set<Adds> }>();
  for (const c of list) {
    const adds = ADDS_IN[c.slot];
    if (!adds) continue;
    const row = rows.get(c.addon) ?? { name: c.addonTitle, adds: new Set<Adds>() };
    row.adds.add(adds);
    rows.set(c.addon, row);
  }
  if (rows.size === 0) return null;
  return [...rows].map(([addon, row]) => ({ addon, name: row.name, adds: ADDS.filter((a) => row.adds.has(a)) }));
}

/** What an addon adds, as its row says it: "search · a title's page · pages". */
export function addsText(adds: readonly Adds[]): string {
  return adds.join(' · ');
}
