import { useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { Home, Film, Tv, Settings, Zap, Bookmark, ChevronRight, type LucideIcon } from 'lucide-react';
import { RAIL_FOCUS, RAIL_LOOK, RAIL_RULE, RAIL_VIEWS, RAIL_WORDS, railLook } from '../../lib/rail';
import { VIEW_PATHS, followsInApp, type View } from '../../lib/viewAddress';
import { toApp } from '../../lib/basepath';

/** Each view's icon. */
const VIEW_ICONS: Record<(typeof RAIL_VIEWS)[number]['id'], LucideIcon> = {
  home: Home,
  movies: Film,
  series: Tv,
  watchlist: Bookmark,
  zap: Zap,
};

interface ChinoSidebarProps {
  activeSection: string;
  onSectionChange: (section: string) => void;
}

export function ChinoSidebar({ activeSection, onSectionChange }: ChinoSidebarProps) {
  // Single button cell shape, reused for logo + nav + settings so they
  // all align vertically: a 48×48 square with 16 px on either side (px-4
  // in the rail's 80), a 24×24 icon inside, and the keyboard's focus ring
  // around the square.
  const cellBase =
    `w-12 h-12 mx-auto flex items-center justify-center rounded-lg transition-all ${RAIL_FOCUS}`;

  // Where the tabs don't fit the rail's height - a phone on its side leaves
  // it some 360 px, and the logo cell, the five tabs and Settings take 432 -
  // their column scrolls: each tab keeps its 48 px, Settings stays pinned at
  // the foot and the logo cell keeps the header's height, and the open tab is
  // scrolled into view as it opens, and after a layout that leaves the
  // column short (the phone turned, the window made smaller). Scrolled by
  // hand, the column stays where it was left until another tab opens or its
  // height changes. Where the tabs fit there is nothing to scroll, and the
  // rail is as it was.
  const navRef = useRef<HTMLElement>(null);
  const tabRefs = useRef(new Map<string, HTMLAnchorElement>());
  // Each item is a link to its view's address (2.C6): a plain press opens
  // the view in place, as before; with a modifier, or the middle button,
  // the browser opens the address as it would, in a new tab.
  const linkTo = (view: View) => ({
    href: toApp(VIEW_PATHS[view]),
    onClick: (e: ReactMouseEvent<HTMLAnchorElement>) => {
      if (!followsInApp(e)) return;
      e.preventDefault();
      onSectionChange(view);
    },
  });
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const reveal = () => {
      if (nav.scrollHeight <= nav.clientHeight) return;
      tabRefs.current.get(activeSection)?.scrollIntoView({ block: 'nearest' });
    };
    reveal();
    let height = nav.clientHeight;
    const resized = new ResizeObserver(() => {
      if (nav.clientHeight === height) return;
      height = nav.clientHeight;
      reveal();
    });
    resized.observe(nav);
    return () => resized.disconnect();
  }, [activeSection]);

  return (
    <aside className={`w-20 bg-chino-bg ${RAIL_RULE} flex-col h-full hidden md:flex`}>
      {/* Logo cell mirrors the header's height (its 64 px under the
          status bar's inset, --chino-header) so the icon and the search
          bar sit on the same baseline; border-b separates it from the
          nav, matching the design reference. */}
      <div className="h-[var(--chino-header)] pt-[var(--chino-safe-top)] shrink-0 flex items-center justify-center border-b border-chino-border">
        {/* The mark ">c": the design system's chevron and the c of chino
            (2.C2). */}
        <a
          {...linkTo('home')}
          title={RAIL_WORDS.mark}
          aria-label={RAIL_WORDS.mark}
          className={`${cellBase} gap-0.5 hover:opacity-90`}
        >
          <ChevronRight className={RAIL_LOOK.chevron} strokeWidth={3} aria-hidden="true" />
          <span className={RAIL_LOOK.c} aria-hidden="true">c</span>
        </a>
      </div>

      <nav
        ref={navRef}
        aria-label={RAIL_WORDS.rail}
        // The bar of another device starts beside the rail (index.css).
        data-rail=""
        className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-1 scroll-py-1 space-y-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {RAIL_VIEWS.map((item) => {
          const Icon = VIEW_ICONS[item.id];
          const isActive = activeSection === item.id;
          return (
            <a
              key={item.id}
              ref={(el) => {
                if (el) tabRefs.current.set(item.id, el);
                else tabRefs.current.delete(item.id);
              }}
              {...linkTo(item.id)}
              aria-label={item.name}
              title={item.name}
              aria-current={isActive ? 'page' : undefined}
              className={`${cellBase} ${railLook(isActive)}`}
            >
              <Icon className="w-6 h-6" aria-hidden="true" />
            </a>
          );
        })}
      </nav>

      <div className="shrink-0 p-4">
        <a
          {...linkTo('settings')}
          aria-label={RAIL_WORDS.settings}
          title={RAIL_WORDS.settings}
          aria-current={activeSection === 'settings' ? 'page' : undefined}
          className={`${cellBase} ${railLook(activeSection === 'settings')}`}
        >
          <Settings className="w-6 h-6" aria-hidden="true" />
        </a>
      </div>
    </aside>
  );
}
