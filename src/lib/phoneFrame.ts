// The web's frame on a phone held upright (docs/chino, the frame, section
// 2.4.1, figures 2.8 and 2.9; change 2.C3): a bar with chino led by the design
// system's chevron, the search icon, the bell and the avatar; five tabs at the
// foot, zap the fifth, each its icon alone and named for a screen reader, the
// current one blue with a blue bar on its top edge. Settings is in the
// avatar's menu (2.C1), no longer a tab.
//
// The bar and the tabs are 56 px high each, the avatar 28 px, and everything
// that can be touched answers on 48 px at least. Below 768 px, as the web
// tells a phone today (2.C4 changes that).
//
// Pure: phoneFrame.test.ts runs it under node --test.

/** The product's name, in the bar (2.8). */
export const PRODUCT_NAME = 'chino';

/** The phone's tabs, in their order, each with the name a screen reader says
 *  (2.8: "home · movies · shows · watchlist · zap"). `id` is the view's. */
export const PHONE_TABS = [
  { id: 'home', name: 'home' },
  { id: 'movies', name: 'movies' },
  { id: 'series', name: 'shows' },
  { id: 'watchlist', name: 'watchlist' },
  { id: 'zap', name: 'zap' },
] as const;

/** The view's tab, or null where none is current: settings, search, an
 *  addon's page. */
export function currentTab(view: string): string | null {
  return PHONE_TABS.some((t) => t.id === view) ? view : null;
}

/** The search icon's name for a screen reader (2.8), and the back arrow's
 *  that closes the field it opens (the design system's top bar). */
export const SEARCH_WORDS = {
  open: 'search',
  close: 'close search',
} as const;

/** The avatar's size: 28 px on a phone, 36 px on a computer, as today. */
export const AVATAR_SIZE = { phone: 28, computer: 36 } as const;

/** Its sizes and looks, in rem so they grow with the text. */
export const PHONE_LOOK = {
  /** A control in the bar: 48 px square at least on a phone. */
  touch: 'min-w-[3rem] min-h-[3rem] flex items-center justify-center',
  /** chino, led by the chevron in blue: the design system's product name,
   *  in the mono face, bold, lowercase. */
  product: 'min-h-[3rem] pl-3.5 pr-2 flex items-center gap-1.5 font-mono font-bold text-[1.125rem] text-chino-text hover:text-chino-fg',
  chevron: 'w-4 h-4 text-chino-accent',
  /** A tab: the bar's height and an equal share of its width. */
  tab: 'relative flex-1 min-h-[3rem] flex items-center justify-center transition-colors',
  tabCurrent: 'text-chino-accent before:absolute before:top-0 before:inset-x-0 before:h-0.5 before:bg-chino-accent',
  tabOther: 'text-chino-muted hover:text-chino-text',
} as const;

// ─── the search on a phone ───────────────────────────────────────────────────
//
// The search icon opens the field across the bar, with the focus in it - given
// in the press itself, so a phone brings up its keyboard - and a back arrow;
// the back arrow closes the search and gives the bar back, with the page as it
// was (search, 9.4.1 item 1, 9.6.2): on another page the field closes and
// empties, and the focus is back on the icon; on the search's own page
// (/search?q=…) the search is the page, so the back arrow leaves it, one step
// back where the app was before it, else home. A view chosen - a tab on a
// phone - closes the search too, the field emptied, and the focus stays on
// the tab that was pressed (9.6.2).

/** Whether the field is open as the bar first shows: on the search's page,
 *  with its words. */
export function searchOpenAtStart(onSearchPage: boolean, words: string): boolean {
  return onSearchPage && words.trim() !== '';
}

/** What a press does to the phone's search. */
export interface SearchStep {
  /** The field is open after it. */
  open: boolean;
  /** The words are emptied. */
  empty: boolean;
  /** The search's page is left, the way it was reached. */
  leave: boolean;
  /** Where the focus goes, in the press: the field, the search icon, or
   *  nowhere (the page goes). */
  focus: 'field' | 'icon' | null;
}

/** What the search icon, the back arrow or a view chosen (a tab) does, on
 *  the search's page or on another. A tab leaves the focus where its press
 *  put it, on the tab, and the search's page goes by the view's own address
 *  (2.C6), so nothing is left by the search. */
export function phoneSearchStep(press: 'icon' | 'back' | 'tab', onSearchPage: boolean): SearchStep {
  if (press === 'icon') return { open: true, empty: false, leave: false, focus: 'field' };
  if (press === 'tab') return { open: false, empty: true, leave: false, focus: null };
  if (onSearchPage) return { open: false, empty: false, leave: true, focus: null };
  return { open: false, empty: true, leave: false, focus: 'icon' };
}

/** The bar a phone shows in place of its own while a screen opened from a
 *  view shows (2.4.1; 2.C5): the bar's height, the back arrow on 48 px, and
 *  the screen's name in the mono face. */
export const SCREEN_BAR = {
  bar: 'md:hidden shrink-0 h-[var(--chino-header)] pt-[var(--chino-safe-top)] px-2 flex items-center gap-2 bg-chino-bg border-b border-chino-border',
  back: 'back',
  backButton: 'shrink-0 w-12 h-12 flex items-center justify-center text-chino-text hover:text-chino-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan',
  name: 'min-w-0 flex font-mono text-lg font-semibold text-chino-fg whitespace-nowrap',
} as const;
