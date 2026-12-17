import { ArrowLeft, ChevronRight, History, Search, LogOut, Settings, User } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useAuth } from 'react-oidc-context';
import { useStreamToken } from '../hooks/useStreamToken';
import { forgetTabAccountData } from '../auth/tabAccount';
import { forgetWatchlistChoice } from '../hooks/useWatchlistByKind';
import { forgetHomeRowsChoice } from '../hooks/useHomeRows';
import { forgetContributions, useContributions } from '../hooks/useContributions';
import { FadeImage } from './FadeImage';
import { Avatar } from './Avatar';
import { NoticesBell } from './NoticesBell';
import { SLOT_ICONS } from './ExtensionSlot';
import { stripBase, toApp } from '../lib/basepath';
import { HISTORY_PATH } from '../lib/historyMonths';
import { searchIsMissing, searchUrl } from '../lib/search';
import { addonPagePath, menuItemName, pagesInMenu } from '../lib/addonPages';
import { MENUS } from '../lib/actionMenu';
import {
  USER_MENU_LOOK,
  USER_MENU_WORDS,
  avatarButton,
  avatarPress,
  pressWhileOpen,
  userMenuClosing,
  userMenuGroups,
  userMenuKey,
  userMenuName,
  whoIsSignedIn,
  type MenuClose,
  type UserMenuItem,
} from '../lib/userMenu';
import { AVATAR_SIZE, PHONE_LOOK, PRODUCT_NAME, SEARCH_WORDS, phoneSearchStep, searchOpenAtStart } from '../lib/phoneFrame';
import { leavePage, markEntry } from './leavePage';
import { flushSync } from 'react-dom';

// Per-suggestion shape from /api/v1/search?q=…. Picks the fields we
// actually render so we don't carry the whole catalogue payload around.
interface Suggestion {
  id: string;
  title: string;
  year?: number;
  type: 'movie' | 'series' | 'music' | string;
  poster_url?: string;
}

interface HeaderProps {
  /** Opens settings, the view of the rail's gear, from the avatar's menu. */
  onSettings?: () => void;
  /** Opens home, from chino in the phone's bar. */
  onHome?: () => void;
  /** The view the frame shows: choosing another, a tab on a phone, closes
   *  the search (9.6.2). */
  view?: string;
}

export function Header({ onSettings, onHome, view }: HeaderProps = {}) {
  const auth = useAuth();
  const streamToken = useStreamToken();
  // Initialise the search input from the URL on the /search page so a
  // refresh keeps the query visible.
  const [q, setQ] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('q') ?? '';
  });
  const [open, setOpen] = useState(false);
  // On a phone the search is an icon in the bar, which opens the field
  // across the whole bar, with a back arrow (docs/chino, the frame, 2.4.1;
  // search, 9.4.1; 2.C3). What each press does is lib/phoneFrame.ts's
  // phoneSearchStep. A computer always shows the field.
  const onSearchPage = stripBase(window.location.pathname) === '/search';
  const [searchOpen, setSearchOpen] = useState(() => searchOpenAtStart(onSearchPage, q));
  const searchInput = useRef<HTMLInputElement | null>(null);
  const searchIcon = useRef<HTMLButtonElement | null>(null);
  // The search's page keeps how it was reached, so its back arrow leaves it
  // the way it came.
  useLayoutEffect(() => {
    if (onSearchPage) markEntry();
  }, [onSearchPage]);
  const searchPress = (press: 'icon' | 'back' | 'tab') => {
    const step = phoneSearchStep(press, onSearchPage);
    if (step.leave) {
      leavePage();
      return;
    }
    // Drawn at once, so the focus is given in the press itself: a phone
    // brings up its keyboard only then.
    flushSync(() => {
      setSearchOpen(step.open);
      if (step.empty) setQ('');
      if (!step.open) setOpen(false);
    });
    if (step.focus === 'field') searchInput.current?.focus();
    else if (step.focus === 'icon') searchIcon.current?.focus();
  };
  // A view chosen - a tab - closes an open search, the focus left on the
  // tab (lib/phoneFrame.ts). Not as the bar first shows.
  const shownView = useRef(view);
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    const step = phoneSearchStep('tab', onSearchPage);
    setSearchOpen(step.open);
    if (step.empty) setQ('');
    setOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState<number>(-1);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // The avatar's menu (docs/chino, the frame, figure 2.7; 2.C1,
  // lib/userMenu.ts): who is signed in, account and settings, the pages of
  // the server's addons in a group of their own (addons in the apps,
  // 19.5.5), and sign out under a rule. Separate state from the search
  // suggestions popover so the two don't fight each other. The menu takes
  // its keys itself, as an addon's row menu does (lib/actionMenu.ts): the
  // arrows, Home and End move among its items, Escape closes it back to the
  // avatar, Tab or the focus going elsewhere closes it; its items are one
  // stop of Tab. A click outside it or on the avatar closes it too, and
  // where that leaves the focus nowhere, it is back on the avatar.
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountAt, setAccountAt] = useState(0);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const accountTrigger = useRef<HTMLButtonElement | null>(null);
  const accountItems = useRef<(HTMLButtonElement | null)[]>([]);
  const closeAccount = useCallback(() => setAccountOpen(false), []);
  const { contributions } = useContributions();
  const pages = useMemo(() => pagesInMenu(contributions), [contributions]);
  const groups = useMemo(() => userMenuGroups(pages.length), [pages.length]);
  const who = whoIsSignedIn(auth.user?.profile);
  // "Alex Urban, user menu": the avatar's name and its menu's (2.C9).
  const menuName = userMenuName(who.name);

  // Closes the menu as lib/userMenu.ts says for what closed it: the focus
  // back on the avatar, the key or the press that closed it kept or not.
  const closeMenu = (how: MenuClose, e?: { preventDefault(): void }) => {
    const closing = userMenuClosing(how);
    if (e && !closing.keepKey) e.preventDefault();
    if (closing.focusAvatar) accountTrigger.current?.focus();
    setAccountOpen(false);
  };

  useEffect(() => {
    if (!accountOpen) return;
    MENUS.opened(closeAccount);
    // A press outside it, on the page or on another control: it closes the
    // menu and does nothing else, as on the phone - the focus doesn't move
    // to what was pressed, and its click is taken before it reaches it.
    let swallowUntil = 0;
    const onDown = (e: MouseEvent) => {
      const how = pressWhileOpen(accountRef.current?.contains(e.target as Node) ? (accountTrigger.current?.contains(e.target as Node) ? 'avatar' : 'menu') : 'outside');
      if (how !== 'outside') return;
      const closing = userMenuClosing(how);
      if (closing.swallowPress) {
        e.preventDefault();
        swallowUntil = Date.now() + 1000;
        window.addEventListener('click', swallow, true);
      }
      if (closing.focusAvatar) accountTrigger.current?.focus();
      setAccountOpen(false);
    };
    const swallow = (e: MouseEvent) => {
      window.removeEventListener('click', swallow, true);
      if (Date.now() > swallowUntil) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('mousedown', onDown, true);
    return () => {
      MENUS.closed(closeAccount);
      window.removeEventListener('mousedown', onDown, true);
      // The click of the press that closed it comes after this: it is still
      // taken, once.
      window.setTimeout(() => window.removeEventListener('click', swallow, true), 1000);
    };
  }, [accountOpen, closeAccount]);

  // The item that has the stop of Tab has the focus while the menu is open.
  useEffect(() => {
    if (accountOpen) accountItems.current[accountAt]?.focus();
  }, [accountOpen, accountAt]);

  // The menu's items in their order (lib/userMenu.ts), and its keys.
  const accountCount = groups.reduce((n, g) => n + g.length, 0);
  const onAccountKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = userMenuKey(e.key, accountAt, accountCount);
    if (!step) return;
    if ('focus' in step) {
      e.preventDefault();
      setAccountAt(step.focus);
      return;
    }
    closeMenu(step.close, e);
  };
  const accountItem = (i: number) => ({
    ref: (el: HTMLButtonElement | null) => {
      accountItems.current[i] = el;
    },
    role: 'menuitem',
    tabIndex: i === accountAt ? 0 : -1,
    onFocus: () => setAccountAt(i),
  });

  // Sync on browser back/forward (the SearchPage reads location.search
  // directly; we mirror it here for the input).
  useEffect(() => {
    const onPop = () => setQ(new URLSearchParams(window.location.search).get('q') ?? '');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Click outside → close dropdown. Re-bind whenever the dropdown is
  // open so the listener doesn't run during the (much more common)
  // closed state.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [open]);

  // Debounced search as the user types: the best eight movies and shows,
  // ranked together by the server (/api/v1/search, no people); a server
  // older than the search is asked its list of the query, as before. 200 ms
  // is the Nielsen-style "feels instant" cutoff. Aborts in-flight requests
  // when the query changes so a stale response can't overwrite the current
  // suggestions.
  const token = auth.user?.access_token;
  useEffect(() => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }
    if (!token) return;
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      const get = (url: string) => fetch(url, { signal: ctrl.signal, headers: { Authorization: `Bearer ${token}` } });
      get(searchUrl(trimmed, { limit: 8, people: 0 }))
        .then((r) => (searchIsMissing(r.status) ? get(`/api/v1/items?q=${encodeURIComponent(trimmed)}&limit=8`) : r))
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((j) => {
          const list = (j.items ?? []) as Suggestion[];
          setSuggestions(list);
          setActive(-1);
          if (document.activeElement && wrapRef.current?.contains(document.activeElement)) {
            setOpen(list.length > 0);
          }
        })
        .catch(() => undefined);
    }, 200);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [q, token]);

  // Rewrite poster URLs with the stream token so they don't 401 once
  // OIDC silent-renew rotates the bearer. Stream-token TTL is 6 h.
  const enc = useMemo(() => (streamToken ? encodeURIComponent(streamToken) : ''), [streamToken]);
  const suggestionImg = (s: Suggestion) => {
    if (!s.poster_url) return '';
    return enc ? `${s.poster_url}?stream=${enc}` : s.poster_url;
  };

  const pick = (s: Suggestion) => {
    setOpen(false);
    window.location.assign(toApp(`/i/${encodeURIComponent(s.id)}`));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (active >= 0 && suggestions[active]) {
      pick(suggestions[active]);
      return;
    }
    const trimmed = q.trim();
    if (!trimmed) return;
    setOpen(false);
    window.location.assign(toApp(`/search?q=${encodeURIComponent(trimmed)}`));
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(suggestions.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(-1, i - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const go = (path: string) => {
    closeMenu('item');
    window.location.assign(toApp(path));
  };
  const signOut = () => {
    closeMenu('item');
    forgetWatchlistChoice(auth.user?.access_token);
    forgetHomeRowsChoice(auth.user?.access_token);
    forgetContributions(auth.user?.access_token);
    forgetTabAccountData();
    void auth.signoutRedirect();
  };
  // The same view as the rail's gear, which stays at the rail's foot.
  const openSettings = () => {
    closeMenu('item');
    onSettings?.();
  };
  const renderItem = (item: UserMenuItem, i: number) => {
    switch (item.kind) {
      case 'account':
        return (
          <button key="account" type="button" {...accountItem(i)} onClick={() => go('/me')} className={USER_MENU_LOOK.item}>
            <User className={USER_MENU_LOOK.icon} aria-hidden />
            {USER_MENU_WORDS.account}
          </button>
        );
      case 'history':
        return (
          <button key="history" type="button" {...accountItem(i)} onClick={() => go(HISTORY_PATH)} className={USER_MENU_LOOK.item}>
            <History className={USER_MENU_LOOK.icon} aria-hidden />
            {USER_MENU_WORDS.history}
          </button>
        );
      case 'settings':
        return (
          <button key="settings" type="button" {...accountItem(i)} onClick={openSettings} className={USER_MENU_LOOK.item}>
            <Settings className={USER_MENU_LOOK.icon} aria-hidden />
            {USER_MENU_WORDS.settings}
          </button>
        );
      case 'page': {
        const c = pages[item.page];
        const Icon = SLOT_ICONS[c.icon] ?? SLOT_ICONS.puzzle;
        return (
          <button
            key={`${c.addon}/${c.key}`}
            type="button"
            {...accountItem(i)}
            aria-label={menuItemName(c)}
            onClick={() => go(addonPagePath(c.addon, c.key))}
            className={USER_MENU_LOOK.item}
          >
            <Icon className={USER_MENU_LOOK.icon} aria-hidden />
            {/* Its title, then the addon's name (19.13), as menuItemName
                says them: the name quieter at the item's end; both wrap. */}
            <span className={USER_MENU_LOOK.pageTitle}>{c.title}</span>
            <span className={USER_MENU_LOOK.pageAddon}>{c.addonTitle}</span>
          </button>
        );
      }
      case 'signOut':
        return (
          <button key="signOut" type="button" {...accountItem(i)} onClick={signOut} className={USER_MENU_LOOK.item}>
            <LogOut className={USER_MENU_LOOK.icon} aria-hidden />
            {USER_MENU_WORDS.signOut}
          </button>
        );
    }
  };

  return (
    // 64 px under the status bar's inset (--chino-header, index.css): in an
    // iPhone's home screen app the page is drawn under the translucent
    // status bar, and the header's background reaches up behind it while
    // its search and buttons stay under it. Without an inset, 64 px.
    <header className="relative h-[var(--chino-header)] pt-[var(--chino-safe-top)] bg-chino-bg border-b border-chino-border flex items-center justify-between px-1 md:px-4">
      {/* A phone's bar: chino, led by the chevron; it leads home. */}
      {!searchOpen ? (
        <button type="button" onClick={onHome} className={`md:hidden ${PHONE_LOOK.product}`}>
          <ChevronRight className={PHONE_LOOK.chevron} strokeWidth={3} aria-hidden="true" />
          {PRODUCT_NAME}
        </button>
      ) : (
        <button type="button" onClick={() => searchPress('back')} aria-label={SEARCH_WORDS.close} title={SEARCH_WORDS.close} className={`md:hidden shrink-0 text-chino-text ${PHONE_LOOK.touch}`}>
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>
      )}
      <div ref={wrapRef} className={`${searchOpen ? 'flex-1 mr-2' : 'hidden'} md:mr-0 md:block md:flex-1 max-w-xl relative`}>
        <form onSubmit={submit}>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-chino-muted" />
            <input
              ref={searchInput}
              type="search"
              value={q}
              onChange={(e) => { setQ(e.target.value); setOpen(true); }}
              onFocus={() => suggestions.length > 0 && setOpen(true)}
              onKeyDown={onKey}
              placeholder="Search movies, shows…"
              className="w-full bg-chino-surface border border-chino-border rounded-lg pl-10 pr-4 py-2 text-chino-text placeholder-chino-muted focus:outline-none focus:border-chino-accent focus:ring-1 focus:ring-chino-accent"
              autoComplete="off"
            />
          </div>
        </form>

        {open && suggestions.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-chino-surface border border-chino-border rounded-lg shadow-2xl overflow-hidden z-50">
            {suggestions.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(s)}
                className={`flex items-center gap-3 w-full px-3 py-2 text-left transition-colors ${i === active ? 'bg-white/10' : 'hover:bg-white/5'}`}
              >
                <div className="shrink-0 w-10 h-14 rounded bg-chino-bg overflow-hidden">
                  <FadeImage src={s.poster_url ? suggestionImg(s) : ''} alt={s.title} fallbackTitle={s.title} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-chino-text truncate">{s.title}</div>
                  <div className="text-xs text-chino-muted">
                    {s.year ? <>{s.year} · </> : null}
                    {/* The grid's and the nav's word: a show, a movie. */}
                    {s.type === 'series' ? 'Show' : s.type === 'movie' ? 'Movie' : s.type}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={`${searchOpen ? 'hidden md:flex' : 'flex'} items-center md:gap-4 md:ml-6`}>
        <button
          ref={searchIcon}
          type="button"
          onClick={() => searchPress('icon')}
          aria-label={SEARCH_WORDS.open}
          title={SEARCH_WORDS.open}
          className={`md:hidden text-chino-text ${PHONE_LOOK.touch}`}
        >
          <Search className="w-5 h-5" aria-hidden="true" />
        </button>
        <NoticesBell />
        <div
          ref={accountRef}
          // Not positioned: the menu is placed on the bar, under its foot,
          // its right edge on the avatar's: the bar's padding, and on a
          // phone the 10 px between the avatar and the edge of its 48.
          className="flex"
          onBlur={(e) => {
            // The focus went elsewhere on the page, by a key.
            const to = e.relatedTarget as Node | null;
            if (accountOpen && to && !accountRef.current?.contains(to)) closeMenu('focusLeft');
          }}
        >
          <button
            ref={accountTrigger}
            onClick={() => {
              const step = avatarPress(accountOpen);
              if ('close' in step) {
                closeMenu(step.close);
                return;
              }
              setAccountAt(step.focus);
              setAccountOpen(true);
            }}
            className={`group ${PHONE_LOOK.touch} md:min-w-0 md:min-h-0`}
            {...avatarButton(who.name, accountOpen)}
          >
            {/* The button says whose it is and what it opens; the square
                inside, named by the account, is left unread, and its own
                tooltip gives way to the button's. */}
            <span aria-hidden="true" className="pointer-events-none block group-hover:ring-2 group-hover:ring-chino-accent/40 transition-shadow">
              {/* 28 px on a phone, in its 48 px to touch; 36 px on a
                  computer. */}
              <Avatar size={AVATAR_SIZE.phone} className="md:hidden" />
              <Avatar size={AVATAR_SIZE.computer} className="hidden md:flex" />
            </span>
          </button>
          {accountOpen && (
            // The sheet: who is signed in at its top, outside the menu's
            // items, and the menu, which a screen reader is told is theirs.
            <div className={`absolute right-3.5 md:right-4 top-full mt-1 ${USER_MENU_LOOK.sheet}`}>
              <div id="user-menu-who" className={USER_MENU_LOOK.who}>
                <div className={USER_MENU_LOOK.name}>{who.name}</div>
                {who.email ? <div className={USER_MENU_LOOK.email}>{who.email}</div> : null}
              </div>
              <div role="menu" aria-label={menuName} aria-describedby="user-menu-who" onKeyDown={onAccountKey}>
                {(() => {
                  let n = 0;
                  return groups.map((group, g) => (
                    <div key={g} role="group" className={USER_MENU_LOOK.group}>
                      {group.map((item) => renderItem(item, n++))}
                    </div>
                  ));
                })()}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
