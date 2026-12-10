// An addon's sections on a title's page (docs/chino, addons in the apps,
// 19.5.2): a section for each contribution to `title.section`, three at the
// most, after "More like this", or last on the page where the title has
// none - lines of facts, or a row of cards.
//
// The page hands a section the catalog's id of the title, and nothing else:
// portal-api reads the title's kind and its identities outside the library
// (TMDB, IMDb, TVDB) from the catalog itself, and doesn't ask the addon for a
// section that takes an identity the title lacks (19.3.2). A section is asked
// once the page's own parts show, and again only for another title or
// another list of contributions; one with nothing in it and one that failed
// are left out with their heading. Nothing of an addon joins the page's row
// of actions.
//
// Pure: titleSections.test.ts runs it under node --test.

import { SLOT_LIMITS, inSlot, type Contribution } from './contributions.ts';

/** The sections a title's page shows: the contributions to
 *  `title.section`, in the order of the list, three at the most. */
export function titleSectionsOf(list: readonly Contribution[]): Contribution[] {
  return inSlot(list, 'title.section').slice(0, SLOT_LIMITS['title.section']);
}

/**
 * The catalog id a title's page asks its sections for: a movie's or a
 * series' own; for an episode, its show's, as an episode's page is its
 * show's (the web's page goes to the show before it asks; the rule holds
 * for any page that shows an episode as its show). null for anything else,
 * and for an episode without a show: no section is asked.
 */
export function sectionTitleId(title: { type?: string; parent_id?: string }, id: string): string | null {
  if (!id) return null;
  if (title.type === 'movie' || title.type === 'series') return id;
  if (title.type === 'episode' && title.parent_id) return title.parent_id;
  return null;
}

/** What a section is handed: the title's catalog id, as `title`. */
export function sectionValues(titleId: string): { title: string } {
  return { title: titleId };
}
