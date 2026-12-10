import { Search, LogOut, UserCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useAuth } from 'react-oidc-context';
import { useStreamToken } from '../hooks/useStreamToken';
import { forgetTabAccountData } from '../auth/tabAccount';
import { forgetWatchlistChoice } from '../hooks/useWatchlistByKind';
import { forgetContributions, useContributions } from '../hooks/useContributions';
import { FadeImage } from './FadeImage';
import { Avatar } from './Avatar';
import { NoticesBell } from './NoticesBell';
import { SLOT_ICONS } from './ExtensionSlot';
import { toApp } from '../lib/basepath';
import { searchIsMissing, searchUrl } from '../lib/search';
import { addonPagePath, menuItemName, pagesInMenu } from '../lib/addonPages';
import { MENUS, menuMove } from '../lib/actionMenu';

// Per-suggestion shape from /api/v1/search?q=…. Picks the fields we
// actually render so we don't carry the whole catalogue payload around.
interface Suggestion {
  id: string;
  title: string;
  year?: number;
  type: 'movie' | 'series' | 'music' | string;
  poster_url?: string;
}

export function Header() {
  const auth = useAuth();
  const streamToken = useStreamToken();
  // Initialise the search input from the URL on the /search page so a
  // refresh keeps the query visible.
  const [q, setQ] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('q') ?? '';
  });
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState<number>(-1);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // The account menu under the avatar - "account" (docs/chino, words: not
  // "profile") and "sign out", in the mono face of a menu's items; between
  // them, in a group of their own, the pages of the server's addons, four at
  // the most, while the server offers one (docs/chino, addons in the apps,
  // 19.5.5): each with its icon of the portal's palette, its title and the
  // addon's name, quieter, at its end. Separate state from the search
  // suggestions popover so the two don't fight each other. The menu takes
  // its keys itself, as an addon's row menu does (lib/actionMenu.ts): the
  // arrows, Home and End move among its items, Escape closes it back to the
  // avatar, Tab or the focus going elsewhere closes it; its items are one
  // stop of Tab.
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountAt, setAccountAt] = useState(0);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const accountTrigger = useRef<HTMLButtonElement | null>(null);
  const accountItems = useRef<(HTMLButtonElement | null)[]>([]);
  const closeAccount = useCallback(() => setAccountOpen(false), []);
  const { contributions } = useContributions();
  const pages = useMemo(() => pagesInMenu(contributions), [contributions]);

  useEffect(() => {
    if (!accountOpen) return;
    MENUS.opened(closeAccount);
    const onClick = (e: MouseEvent) => {
      if (!accountRef.current?.contains(e.target as Node)) setAccountOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    return () => {
      MENUS.closed(closeAccount);
      window.removeEventListener('mousedown', onClick);
    };
  }, [accountOpen, closeAccount]);

  // The item that has the stop of Tab has the focus while the menu is open.
  useEffect(() => {
    if (accountOpen) accountItems.current[accountAt]?.focus();
  }, [accountOpen, accountAt]);

  // account, the pages, sign out: the menu's items in their order.
  const accountCount = 2 + pages.length;
  const onAccountKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const move = menuMove(e.key, accountAt, accountCount);
    if (!move) return;
    if ('focus' in move) {
      e.preventDefault();
      setAccountAt(move.focus);
      return;
    }
    if (move.close === 'back') e.preventDefault();
    accountTrigger.current?.focus();
    setAccountOpen(false);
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

  return (
    // 64 px under the status bar's inset (--chino-header, index.css): in an
    // iPhone's home screen app the page is drawn under the translucent
    // status bar, and the header's background reaches up behind it while
    // its search and buttons stay under it. Without an inset, 64 px.
    <header className="h-[var(--chino-header)] pt-[var(--chino-safe-top)] bg-chino-bg border-b border-chino-border flex items-center justify-between px-4">
      <div ref={wrapRef} className="flex-1 max-w-xl relative">
        <form onSubmit={submit}>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-chino-muted" />
            <input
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

      <div className="flex items-center gap-4 ml-6">
        <NoticesBell />
        <div
          ref={accountRef}
          className="relative"
          onBlur={(e) => {
            // The focus went elsewhere on the page: a click there, or Tab.
            const to = e.relatedTarget as Node | null;
            if (accountOpen && to && !accountRef.current?.contains(to)) setAccountOpen(false);
          }}
        >
          <button
            ref={accountTrigger}
            onClick={() => {
              setAccountAt(0);
              setAccountOpen((v) => !v);
            }}
            className="hover:ring-2 hover:ring-chino-accent/40 transition-shadow"
            title="Account"
            aria-haspopup="menu"
            aria-expanded={accountOpen}
          >
            <Avatar size={36} />
          </button>
          {accountOpen && (
            <div
              role="menu"
              aria-label="Account"
              onKeyDown={onAccountKey}
              className="absolute right-0 top-full mt-1 min-w-[180px] w-max max-w-[calc(100vw-2rem)] bg-chino-surface border border-chino-border rounded-md shadow-2xl py-1 z-50"
            >
              <button
                {...accountItem(0)}
                onClick={() => { setAccountOpen(false); window.location.assign(toApp('/me')); }}
                className="w-full text-left px-3 py-2 text-sm font-mono text-chino-text hover:bg-chino-surface-2 focus:bg-chino-surface-2 focus:outline-none flex items-center gap-2"
              >
                <UserCircle className="w-4 h-4" aria-hidden />
                account
              </button>
              {pages.length > 0 ? (
                <>
                  <div role="separator" className="my-1 border-t border-chino-border" />
                  {pages.map((c, i) => {
                    const Icon = SLOT_ICONS[c.icon] ?? SLOT_ICONS.puzzle;
                    return (
                      <button
                        key={`${c.addon}/${c.key}`}
                        {...accountItem(1 + i)}
                        aria-label={menuItemName(c)}
                        onClick={() => { setAccountOpen(false); window.location.assign(toApp(addonPagePath(c.addon, c.key))); }}
                        className="w-full text-left px-3 py-2 text-sm font-mono text-chino-text hover:bg-chino-surface-2 focus:bg-chino-surface-2 focus:outline-none flex items-center gap-2"
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden />
                        <span className="shrink-0 max-w-[60%] truncate">{c.title}</span>
                        {/* Its title, then the addon's name (19.13), as
                            menuItemName says them: the name drawn quieter at
                            the item's end, and cut first where the menu is
                            too narrow. */}
                        <span className="ml-auto pl-6 min-w-[3rem] truncate text-chino-muted">{c.addonTitle}</span>
                      </button>
                    );
                  })}
                  <div role="separator" className="my-1 border-t border-chino-border" />
                </>
              ) : null}
              <button
                {...accountItem(1 + pages.length)}
                onClick={() => { setAccountOpen(false); forgetWatchlistChoice(auth.user?.access_token); forgetContributions(auth.user?.access_token); forgetTabAccountData(); void auth.signoutRedirect(); }}
                className="w-full text-left px-3 py-2 text-sm font-mono text-chino-text hover:bg-chino-surface-2 focus:bg-chino-surface-2 focus:outline-none flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" aria-hidden />
                sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
