// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_MENU_LOOK,
  USER_MENU_WORDS,
  avatarPress,
  pressWhileOpen,
  userMenuClosing,
  userMenuGroups,
  userMenuKey,
  avatarButton,
  userMenuName,
  whoIsSignedIn,
} from './userMenu.ts';

const classes = (look: string) => look.split(/\s+/);
const rem = (look: string, prefix: string) => {
  const m = classes(look).find((c) => c.startsWith(prefix));
  return m ? Number(m.match(/([\d.]+)rem/)?.[1]) : NaN;
};

test('2.C1, 16.C29: the menu says account, watch history, settings and sign out, in the words of 2.8 and 16.9', () => {
  assert.deepEqual(USER_MENU_WORDS, { account: 'account', history: 'watch history', settings: 'settings', signOut: 'sign out' });
});

test('2.C1, 16.C29: account, watch history and settings, then the pages in a group of their own, then sign out apart under a rule', () => {
  assert.deepEqual(userMenuGroups(0), [[{ kind: 'account' }, { kind: 'history' }, { kind: 'settings' }], [{ kind: 'signOut' }]]);
  assert.deepEqual(userMenuGroups(2), [
    [{ kind: 'account' }, { kind: 'history' }, { kind: 'settings' }],
    [{ kind: 'page', page: 0 }, { kind: 'page', page: 1 }],
    [{ kind: 'signOut' }],
  ]);
  // Sign out is in a group of its own, with pages or without; each group
  // has its rule.
  for (const n of [0, 1, 4]) assert.deepEqual(userMenuGroups(n).at(-1), [{ kind: 'signOut' }], String(n));
  assert.ok(classes(USER_MENU_LOOK.group).includes('border-t'));
});

test('2.C1: who is signed in: the name and, quieter, the email address - not said twice', () => {
  assert.deepEqual(whoIsSignedIn({ name: 'Alex Urban', email: 'alex@example.org' }), { name: 'Alex Urban', email: 'alex@example.org' });
  assert.deepEqual(whoIsSignedIn({ email: 'alex@example.org' }), { name: 'alex@example.org', email: '' });
  assert.deepEqual(whoIsSignedIn({ preferred_username: 'alex' }), { name: 'alex', email: '' });
  assert.deepEqual(whoIsSignedIn(undefined), { name: '', email: '' });
  assert.ok(classes(USER_MENU_LOOK.email).includes('text-chino-muted'));
  assert.ok(classes(USER_MENU_LOOK.name).includes('text-chino-fg'));
});

test('2.C1: the avatar opens the menu on its first item, and a second press closes it, the focus back on the avatar', () => {
  assert.deepEqual(avatarPress(false), { open: true, focus: 0 });
  assert.deepEqual(avatarPress(true), { close: 'avatar' });
  assert.deepEqual(userMenuClosing('avatar'), { focusAvatar: true, swallowPress: false, keepKey: false });
});

test('2.C1: the arrow keys go round all its items, settings among them; Home and End to the ends', () => {
  // account, watch history, settings, two pages, sign out.
  const n = userMenuGroups(2).flat().length;
  assert.equal(n, 6);
  assert.deepEqual(userMenuKey('ArrowDown', 0, n), { focus: 1 });
  assert.deepEqual(userMenuKey('ArrowDown', 5, n), { focus: 0 });
  assert.deepEqual(userMenuKey('ArrowUp', 0, n), { focus: 5 });
  assert.deepEqual(userMenuKey('Home', 3, n), { focus: 0 });
  assert.deepEqual(userMenuKey('End', 0, n), { focus: 5 });
  // Letters and Enter are the items' own.
  assert.equal(userMenuKey('a', 0, n), null);
  assert.equal(userMenuKey('Enter', 0, n), null);
});

test('2.C1: Esc closes it, the focus back on the avatar; Tab closes it and goes on from the avatar', () => {
  assert.deepEqual(userMenuKey('Escape', 2, 5), { close: 'escape' });
  assert.deepEqual(userMenuClosing('escape'), { focusAvatar: true, swallowPress: false, keepKey: false });
  assert.deepEqual(userMenuKey('Tab', 2, 5), { close: 'tab' });
  assert.deepEqual(userMenuClosing('tab'), { focusAvatar: true, swallowPress: false, keepKey: true });
});

test('2.C1: a press outside it closes it and presses nothing else, the focus back on the avatar, as on the phone', () => {
  assert.equal(pressWhileOpen('outside'), 'outside');
  assert.deepEqual(userMenuClosing('outside'), { focusAvatar: true, swallowPress: true, keepKey: false });
  // A press on the avatar closes it too; one in the menu leaves it to the item.
  assert.equal(pressWhileOpen('avatar'), 'avatar');
  assert.equal(pressWhileOpen('menu'), null);
});

test('2.C1: an item chosen, or the focus leaving by a key, closes it where the person went', () => {
  assert.deepEqual(userMenuClosing('item'), { focusAvatar: false, swallowPress: false, keepKey: true });
  assert.deepEqual(userMenuClosing('focusLeft'), { focusAvatar: false, swallowPress: false, keepKey: true });
});

test("2.C1: the phone's sizes: at least 248 px wide (the design system: 192), up to 20 rem, items a finger high, in rem; scrolls under the bar", () => {
  assert.equal(rem(USER_MENU_LOOK.sheet, 'min-w-['), 15.5);
  assert.ok(15.5 * 16 >= 192);
  assert.equal(rem(USER_MENU_LOOK.sheet, 'max-w-['), 20);
  assert.equal(rem(USER_MENU_LOOK.item, 'min-h-['), 3);
  assert.ok(classes(USER_MENU_LOOK.sheet).includes('overflow-y-auto'));
  assert.ok(classes(USER_MENU_LOOK.sheet).some((c) => c.startsWith('max-h-[') && c.includes('--chino-header')));
  // Square, as the design system's menu; no size in px.
  for (const look of Object.values(USER_MENU_LOOK)) {
    for (const c of classes(look)) {
      assert.doesNotMatch(c, /rounded/, c);
      assert.doesNotMatch(c, /\d+px/, c);
    }
  }
});

test("2.C1: an addon's name wraps at the item's end, where the phone wraps it, never cut off", () => {
  for (const look of [USER_MENU_LOOK.pageTitle, USER_MENU_LOOK.pageAddon]) {
    assert.ok(classes(look).includes('break-words'), look);
    assert.ok(!classes(look).includes('truncate'), look);
  }
  assert.ok(classes(USER_MENU_LOOK.pageAddon).includes('text-chino-muted'));
  assert.ok(classes(USER_MENU_LOOK.pageAddon).includes('ml-auto'));
  // The title up to five eighths, the name the rest.
  assert.ok(classes(USER_MENU_LOOK.pageTitle).includes('max-w-[62.5%]'));
  assert.ok(classes(USER_MENU_LOOK.pageAddon).includes('flex-1'));
  assert.ok(classes(USER_MENU_LOOK.item).includes('font-mono'));
});

test('2.C9: a screen reader hears the avatar as "Alex Urban, user menu", or "user menu" for an account without a name', () => {
  assert.equal(userMenuName('Alex Urban'), 'Alex Urban, user menu');
  assert.equal(userMenuName(whoIsSignedIn({ email: 'alex@example.org' }).name), 'alex@example.org, user menu');
  assert.equal(userMenuName('  '), 'user menu');
  assert.equal(userMenuName(''), 'user menu');
});

test('2.C9: the avatar is a button with that name and tooltip, that opens a menu and says whether it is open; no longer "Account"', () => {
  assert.deepEqual(avatarButton('Alex Urban', false), {
    'aria-label': 'Alex Urban, user menu',
    title: 'Alex Urban, user menu',
    'aria-haspopup': 'menu',
    'aria-expanded': false,
  });
  assert.equal(avatarButton('Alex Urban', true)['aria-expanded'], true);
  assert.notEqual(avatarButton('', false)['aria-label'], 'Account');
});
