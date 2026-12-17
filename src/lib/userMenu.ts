// The avatar's menu (docs/chino, the frame, figure 2.7 and section 2.4.1;
// change 2.C1), drawn as the design system's user menu, as the phone app
// draws it: who is signed in, the name and, quieter, the email address; then
// account and settings; the pages of the server's addons in a group of their
// own, four at the most (addons in the apps, 19.5.5); and sign out last, set
// apart under a rule. Each group has a rule above it.
//
// Its keys are an action menu's (actionMenu.ts menuMove): the arrows go round,
// Home and End to the first and the last item, Esc closes it back to the
// avatar, Tab closes it and lets the focus go on. What closes it, and where
// the focus goes then, is userMenuClosing's: as on the phone, a press outside
// it only closes it, and presses nothing under it.
//
// Pure: userMenu.test.ts runs it under node --test.

import type { AvatarClaims } from './accountAvatar.ts';
import { menuMove } from './actionMenu.ts';

/** The menu's words (2.8, 16.9): account · watch history · settings · sign out. */
export const USER_MENU_WORDS = {
  account: 'account',
  history: 'watch history',
  settings: 'settings',
  signOut: 'sign out',
} as const;

/** The avatar for a screen reader, and the menu it opens: whose it is and
 *  what it opens, "Alex Urban, user menu" (2.8, change 2.C9), as the phone
 *  app names it; "user menu" for an account without a name. Whether the
 *  menu is open is the avatar's aria-expanded. */
export function userMenuName(name: string): string {
  const who = name.trim();
  return who ? `${who}, user menu` : 'user menu';
}

/** What the avatar's button says to a screen reader and as its tooltip:
 *  its name, that it opens a menu, and whether the menu is open (2.C9). The
 *  menu has the same name. */
export function avatarButton(name: string, open: boolean) {
  const label = userMenuName(name);
  return { 'aria-label': label, title: label, 'aria-haspopup': 'menu' as const, 'aria-expanded': open };
}

/** One of the menu's items: the app's own, or the addons' page at `page`, an
 *  index into the pages the menu shows. */
export type UserMenuItem =
  | { kind: 'account' }
  | { kind: 'history' }
  | { kind: 'settings' }
  | { kind: 'page'; page: number }
  | { kind: 'signOut' };

/** The menu's items in their groups, in their order: account, watch history and settings;
 *  the pages, where there are any; sign out. A group has a rule above it. */
export function userMenuGroups(pages: number): UserMenuItem[][] {
  const groups: UserMenuItem[][] = [[{ kind: 'account' }, { kind: 'history' }, { kind: 'settings' }]];
  if (pages > 0) groups.push(Array.from({ length: pages }, (_, page) => ({ kind: 'page' as const, page })));
  groups.push([{ kind: 'signOut' }]);
  return groups;
}

/** Who is signed in, at the top of the menu: the account's name and its
 *  email address - '' where there is none, or where the name is the address
 *  already, so it isn't said twice. */
export function whoIsSignedIn(claims: AvatarClaims | undefined): { name: string; email: string } {
  const name = claims?.name || claims?.preferred_username || claims?.email || '';
  const email = (claims?.email ?? '').trim();
  return { name, email: email && email !== name ? email : '' };
}

/**
 * Its sizes, as the phone app has them: at least as wide as figure 2.7 draws
 * it (248 px, so more than the design system's 192 px), wider for longer
 * words up to the design system's 20 rem, and a finger high (the design
 * system's item on a touch screen, 48 px). In rem, so they grow with the
 * text.
 */
export const USER_MENU_LOOK = {
  /** The sheet: square, on the surface, its frame the heavier border; as
   *  high as the room under the bar, and it scrolls where it is higher. */
  sheet:
    'min-w-[min(15.5rem,calc(100vw-1rem))] w-max max-w-[min(20rem,calc(100vw-1rem))] max-h-[calc(100dvh-var(--chino-header)-0.5rem)] overflow-y-auto bg-chino-surface border border-chino-border-2 shadow-2xl z-50',
  /** Who is signed in. */
  who: 'px-3 py-3',
  name: 'text-sm font-semibold text-chino-fg break-words',
  email: 'mt-0.5 text-xs text-chino-muted break-words',
  /** A group, under its rule. */
  group: 'border-t border-chino-border-2 py-1',
  /** An item: its icon and its words in the mono face; the one under the
   *  pointer on the lighter surface, and the one the keys moved to on it
   *  with a blue bar on its left edge, as on the phone. Opened by a pointer,
   *  the menu has its first item focused but marks none, as the phone's. */
  item:
    'relative w-full min-h-[3rem] px-3 py-1 flex items-center gap-3 text-left font-mono text-sm text-chino-text hover:bg-chino-surface-2 hover:text-chino-fg focus-visible:bg-chino-surface-2 focus-visible:text-chino-fg focus:outline-none focus-visible:before:absolute focus-visible:before:inset-y-0 focus-visible:before:left-0 focus-visible:before:w-0.5 focus-visible:before:bg-chino-accent',
  icon: 'w-[1.125rem] h-[1.125rem] shrink-0 text-chino-muted',
  /** A page's title, and the addon's name, quieter, at its end: both wrap
   *  where the menu is too narrow, never cut off and never past the menu's
   *  edge. The title keeps its width up to five eighths of the item, and the
   *  name takes the rest, three eighths at the least, as on the phone. */
  pageTitle: 'shrink-0 max-w-[62.5%] break-words',
  pageAddon: 'ml-auto min-w-0 flex-1 text-right break-words text-chino-muted',
} as const;

// ─── what opens and closes it, and where the focus goes ──────────────────────

/** What closes the menu: Esc, Tab, a press on the avatar, a press outside
 *  it, the focus leaving it otherwise, or one of its items chosen. */
export type MenuClose = 'escape' | 'tab' | 'avatar' | 'outside' | 'focusLeft' | 'item';

/** What happens as it closes. */
export interface MenuClosing {
  /** The focus goes back to the avatar. */
  focusAvatar: boolean;
  /** The press that closed it presses nothing else: it doesn't move the
   *  focus, nor click the control it landed on. */
  swallowPress: boolean;
  /** The key that closed it does what it would do after (Tab goes on from
   *  the avatar). */
  keepKey: boolean;
}

/** How the menu closes, by what closed it (2.C1, figure 2.7: "Esc, a click
 *  outside it, or a second click on the avatar, and the focus goes back to
 *  the avatar"; the phone app: a tap outside only closes it). */
export function userMenuClosing(how: MenuClose): MenuClosing {
  switch (how) {
    case 'escape':
    case 'avatar':
      return { focusAvatar: true, swallowPress: false, keepKey: false };
    case 'outside':
      return { focusAvatar: true, swallowPress: true, keepKey: false };
    case 'tab':
      return { focusAvatar: true, swallowPress: false, keepKey: true };
    case 'focusLeft':
    case 'item':
      return { focusAvatar: false, swallowPress: false, keepKey: true };
  }
}

/** Where a press lands while the menu is open: in it, on the avatar, or
 *  anywhere else. */
export type MenuPress = 'menu' | 'avatar' | 'outside';

/** What a press does while the menu is open: one in it leaves it open (an
 *  item does its own); one on the avatar or outside it closes it. */
export function pressWhileOpen(at: MenuPress): MenuClose | null {
  return at === 'menu' ? null : at;
}

/** What a press on the avatar does: opens the menu with its first item
 *  focused, or closes it. */
export function avatarPress(open: boolean): { open: true; focus: number } | { close: MenuClose } {
  return open ? { close: 'avatar' } : { open: true, focus: 0 };
}

/** What a key does in the menu of `count` items, item `at` focused: focus
 *  another item, close it, or nothing (null). */
export function userMenuKey(key: string, at: number, count: number): { focus: number } | { close: MenuClose } | null {
  const move = menuMove(key, at, count);
  if (!move) return null;
  if ('focus' in move) return move;
  return { close: move.close === 'back' ? 'escape' : 'tab' };
}
