// The player's back, and the address of an episode the player goes on to
// (docs/chino, playback: "back returns to where the player was opened
// from").
//
// Every page of the app is a document of its own. A page opens the player
// by going to its address, which adds an entry to the browser's history;
// the player goes on to another episode by replacing its own entry, so a
// row of episodes leaves one. Opened from a page of the app, the entry
// before the player's is that page, and back goes one step back: the
// browser's back from there goes on to the page before it, not to the same
// page once more, and never into an episode. Opened directly - by a link,
// an address typed, a reload - there is no page of the app to go back to,
// and back replaces the player's entry with the title's page, so the
// browser's back from there does not open the player again.
//
// How it was opened, the player reads as it mounts: from the page the
// browser came from, and, for an episode a player went on to, from its
// address, where that player said how the row was opened. Whatever is in
// doubt counts as opened directly. Pure: playerBack.test.ts runs it under
// node --test.

/** In the address of an episode the player goes on to: how the row of
 *  episodes was opened, "app" or "link". Read once, then taken off the
 *  address with the player's other one-time flags. */
export const OPENED_PARAM = 'opened';

/** What the player reads as it mounts. */
export interface PlayerOpening {
  /** The page the browser came from (document.referrer); '' for none. */
  referrer: string;
  /** The player's address as it mounts (location.href), its query on it. */
  here: string;
  /** The app's base path without its last slash: '' at a site's root. */
  base: string;
  /** The path the document was loaded at. Another than the player's: the
   *  app put the player there itself, as after a sign-in's return. */
  loadedAt: string;
  /** How the document was loaded (PerformanceNavigationTiming's type:
   *  "navigate", "reload", "back_forward"); null where the browser doesn't
   *  say. */
  navigation: string | null;
  /** The entries in the browser's history (history.length). */
  entries: number;
  /** The app opened the player in the document it was in (lib/openInPage.ts). */
  inApp?: boolean;
}

function urlOf(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** A path of the site as a path of the app, its base taken off; null for
 *  one that is not the app's. */
function appPath(pathname: string, base: string): string | null {
  if (!base) return pathname || '/';
  if (pathname === base) return '/';
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : null;
}

const PLAYER_PATH = /^\/player\//;

/**
 * Whether the player was opened from a page of the app, so that the entry
 * before its own is that page. Not after a reload, with no entry before it,
 * in a document loaded for another address, or where the browser came from
 * no page of the app. An episode a player went on to is as the row was
 * opened, which its address says; a player's page opens another in no
 * other way, so without that word it counts as opened directly.
 */
export function openedFromApp(o: PlayerOpening): boolean {
  if (o.inApp) return true;
  if (o.navigation === 'reload' || o.entries <= 1) return false;
  const here = urlOf(o.here);
  const from = urlOf(o.referrer);
  if (!here || !from || from.origin !== here.origin || o.loadedAt !== here.pathname) return false;
  const page = appPath(from.pathname, o.base);
  if (page === null) return false;
  const row = here.searchParams.get(OPENED_PARAM);
  if (row !== null) return row === 'app';
  return !PLAYER_PATH.test(page);
}

/** How the player's back leaves: one step back in the browser's history,
 *  or its entry replaced with a page of the app. */
export type PlayerLeave = { by: 'back' } | { by: 'replace'; to: string };

/**
 * The player's back. Opened from a page of the app: one step back, to that
 * page. Opened directly: the player's entry replaced with `parent` - the
 * show's page for an episode, the title's page, home - so the browser's
 * back from there does not land in the player again.
 */
export function playerBack(fromApp: boolean, parent: string): PlayerLeave {
  return fromApp ? { by: 'back' } : { by: 'replace', to: parent };
}

/** The player's address as Zap's expand opens it: at the preview's second.
 *  Marked as Zap's, which is no resume of the title: the pick kept with it
 *  stays out of that play (11.C56). */
export function zapExpandAddress(id: string, sec: number): string {
  return `/player/${encodeURIComponent(id)}?resume=${Math.floor(sec)}&zap=1`;
}

/**
 * The address of an episode the player goes on to, which takes the place of
 * the player's entry: with `binge` for the next one - it starts at its
 * start, past its intro - and with how the row was opened, for that
 * episode's own back.
 */
export function episodeAddress(id: string, { binge, fromApp }: { binge: boolean; fromApp: boolean }): string {
  const query = new URLSearchParams();
  if (binge) query.set('binge', '1');
  query.set(OPENED_PARAM, fromApp ? 'app' : 'link');
  return `/player/${encodeURIComponent(id)}?${query.toString()}`;
}
