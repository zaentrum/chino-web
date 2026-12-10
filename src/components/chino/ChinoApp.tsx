import { useState, type ReactNode } from 'react';
import { ChinoSidebar } from './ChinoSidebar';
import { ChinoMobileNav } from './ChinoMobileNav';
import { Header } from '../Header';
import { HomeSection } from '../sections/HomeSection';
import { MoviesSection } from '../sections/MoviesSection';
import { SeriesSection } from '../sections/SeriesSection';
import { SettingsPage } from '../sections/SettingsPage';
import { SearchPage } from '../SearchPage';
import { ZapSection } from '../sections/ZapSection';
import { WatchlistSection } from '../sections/WatchlistSection';
import { toApp, stripBase } from '../../lib/basepath';
import { ADDON_PAGES, NO_VIEW, framePage } from '../../lib/addonPages';
import { AddonToaster } from '../addons/AddonActions';

/** A page inside the frame that is none of the rail's views or the tabs: an
 *  addon's page (docs/chino, addons in the apps, 19.5.3 and 19.5.4). `bar`
 *  is what a phone shows in place of its bar while it shows - the back
 *  arrow and the page's name; the tabs stay. */
export interface FramePage {
  bar: ReactNode;
  body: ReactNode;
}

interface ChinoAppProps {
  /**
   * When the user lands on /search?q=… we mount ChinoApp with this
   * prop set so the search section is the initial view. The shell
   * (sidebar + header + search input) stays present so the user can
   * refine the query or jump back to Home without losing chrome.
   * undefined → no search context, normal Home landing.
   */
  initialSearchQuery?: string;
  /**
   * Deep-link entry point — /watchlist mounts the shell with this set to
   * 'watchlist' so the lists view is the initial section. Defaults to
   * 'home'.
   */
  initialSection?: string;
  /** A page of an addon's, at its own address: shown in the frame until a
   *  view of the rail or a tab is chosen. */
  page?: FramePage;
}

export function ChinoApp({ initialSearchQuery, initialSection, page }: ChinoAppProps = {}) {
  const [activeSection, setActiveSection] = useState(
    page ? NO_VIEW : initialSearchQuery !== undefined ? 'search' : initialSection ?? 'home',
  );
  const onPage = framePage(page, activeSection);

  // Sidebar / mobile-nav navigations always leave the search view —
  // and when they do we strip the /search?q=… off the address bar so a
  // refresh lands on the section the user actually chose. pushState is
  // enough; we don't need to re-render via popstate because the inner
  // state has already advanced.
  //
  // The watchlist section also keeps the address bar honest: navigating
  // to it pushes /watchlist (so a refresh / share lands back on it), and
  // navigating away from it (when we're sitting on /watchlist) restores
  // the SPA root.
  const changeSection = (s: string) => {
    setActiveSection(s);
    const path = stripBase(window.location.pathname);
    if (s === 'watchlist' && path !== '/watchlist') {
      window.history.pushState({}, '', toApp('/watchlist'));
    } else if (s !== 'watchlist' && path === '/watchlist') {
      window.history.pushState({}, '', toApp('/'));
    } else if (s !== 'search' && path === '/search') {
      window.history.pushState({}, '', toApp('/'));
    } else if (path.startsWith(ADDON_PAGES)) {
      // Leaving an addon's page for a view: its address goes with it.
      window.history.pushState({}, '', toApp('/'));
    }
  };

  const renderSection = () => {
    if (onPage) return onPage.body;
    switch (activeSection) {
      case 'home':
        return <HomeSection onNavigate={changeSection} />;
      case 'movies':
        return <MoviesSection />;
      case 'series':
        return <SeriesSection />;
      case 'watchlist':
        return <WatchlistSection />;
      case 'settings':
        return <SettingsPage />;
      case 'search':
        return <SearchPage query={initialSearchQuery ?? ''} />;
      case 'zap':
        return <ZapSection />;
      default:
        return <HomeSection onNavigate={changeSection} />;
    }
  };

  return (
    <div className="size-full flex bg-chino-bg text-white">
      <ChinoSidebar activeSection={activeSection} onSectionChange={changeSection} />

      <div className="flex-1 flex flex-col overflow-hidden">
        {onPage ? (
          <>
            {/* A phone shows the page's own bar in place of its bar. */}
            <div className="hidden md:block">
              <Header />
            </div>
            {onPage.bar}
          </>
        ) : (
          <Header />
        )}

        {/* Below md, the room the phone's bottom bar covers: its 64 px
            and the home indicator's inset under it (index.css). */}
        <main className="flex-1 overflow-y-auto pb-[var(--chino-bottom-bar)] md:pb-0">
          {/* p-4 (1rem) on all breakpoints so the section content
              lines up with the search bar's px-4 (1rem) in Header —
              no jog between header content and main content edges. */}
          <div className="p-4">
            {renderSection()}
          </div>
        </main>

        <ChinoMobileNav activeSection={activeSection} onSectionChange={changeSection} />
      </div>
      {/* The toasts of an addon's actions, there before the first (19.7),
          and gone with the page: a view of the rail or a tab takes them. */}
      {onPage ? <AddonToaster /> : null}
    </div>
  );
}
