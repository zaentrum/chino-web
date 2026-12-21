import { Home, Film, Tv, Zap, Bookmark, type LucideIcon } from 'lucide-react';
import { PHONE_LOOK, PHONE_TABS, currentTab } from '../../lib/phoneFrame';

interface ChinoMobileNavProps {
  activeSection: string;
  onSectionChange: (section: string) => void;
}

/** Each tab's icon, as the rail draws it. */
const TAB_ICONS: Record<(typeof PHONE_TABS)[number]['id'], LucideIcon> = {
  home: Home,
  movies: Film,
  series: Tv,
  watchlist: Bookmark,
  zap: Zap,
};

/**
 * The phone's tabs (docs/chino, the frame, figure 2.9; 2.C3): home, movies,
 * shows, watchlist and zap, each its icon alone, its name what a screen
 * reader says (lib/phoneFrame.ts). The current one is blue, with a blue bar
 * on its top edge, so it never shows by colour alone, and aria-current says
 * so; settings is in the avatar's menu. Each tab is the bar's height and an
 * equal share of its width - 72 x 56 px on a 360 px phone - so a touch
 * anywhere on the bar lands on a tab.
 *
 * Under an iPhone's home indicator (a home screen app, drawn to the screen's
 * foot: viewport-fit=cover) the bar reaches down behind it, as the app's bar
 * behind the system's navigation bar, and keeps its tabs above it: it is the
 * tabs' 56 px over the inset (--chino-bottom-bar, index.css), the inset its
 * padding. Without an inset - Android, a desktop - that is 56 px.
 */
export function ChinoMobileNav({ activeSection, onSectionChange }: ChinoMobileNavProps) {
  const current = currentTab(activeSection);
  return (
    <nav className="chino-bottom-bar md:hidden fixed bottom-0 left-0 right-0 h-[var(--chino-bottom-bar)] pb-[var(--chino-safe-bottom)] bg-chino-bg border-t border-chino-border flex z-40">
      {PHONE_TABS.map((tab) => {
        const Icon = TAB_ICONS[tab.id];
        const isActive = current === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSectionChange(tab.id)}
            aria-label={tab.name}
            aria-current={isActive ? 'page' : undefined}
            className={`${PHONE_LOOK.tab} ${isActive ? PHONE_LOOK.tabCurrent : PHONE_LOOK.tabOther}`}
          >
            <Icon className="w-6 h-6" aria-hidden="true" />
          </button>
        );
      })}
    </nav>
  );
}
