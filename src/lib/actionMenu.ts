// A list row's action menu, the design system's (docs/chino, addons in the
// apps, 19.6 and 19.9): what its keys do, and that one is open at a time.
// The menu takes its keys itself, on its own element, never the page's; its
// items are one stop of Tab, the one last focused. Pure:
// contributionContent.test.ts runs it under node --test.

/** What a key does in a menu: focus the item at an index, close the menu
 *  and give the focus back to its trigger, or close it and let the focus go
 *  on to what follows. */
export type MenuMove = { focus: number } | { close: 'back' } | { close: 'on' };

/**
 * What `key` does in a menu of `count` items whose item `at` has the focus:
 * the arrows go round, Home and End go to the first and the last, Escape
 * closes it back to its trigger, Tab closes it and lets the focus go on.
 * null for a key the menu leaves alone.
 */
export function menuMove(key: string, at: number, count: number): MenuMove | null {
  if (key === 'Escape') return { close: 'back' };
  if (key === 'Tab') return { close: 'on' };
  if (count === 0) return null;
  const from = at >= 0 && at < count ? at : -1;
  switch (key) {
    case 'ArrowDown':
      return { focus: (from + 1) % count };
    case 'ArrowUp':
      return { focus: from === -1 ? count - 1 : (from - 1 + count) % count };
    case 'Home':
      return { focus: 0 };
    case 'End':
      return { focus: count - 1 };
    default:
      return null;
  }
}

/** The page's open menu, so that opening one closes any other. */
export interface OpenMenus {
  /** A menu opened: any other open one closes. */
  opened(close: () => void): void;
  /** A menu closed, or went: it is no longer the open one. */
  closed(close: () => void): void;
}

export function openMenus(): OpenMenus {
  let open: (() => void) | null = null;
  return {
    opened(close) {
      if (open && open !== close) open();
      open = close;
    },
    closed(close) {
      if (open === close) open = null;
    },
  };
}

/** The app's: one menu open at a time, on any page. */
export const MENUS = openMenus();
