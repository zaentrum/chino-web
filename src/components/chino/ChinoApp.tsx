import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
import { NO_VIEW, framePage, inAppEntry } from '../../lib/addonPages';
import { SCREEN_BAR } from '../../lib/phoneFrame';
import { SETTINGS_WORDS } from '../../lib/chromeWords';
import { leavePage, markEntry } from '../leavePage';
import { ScreenBar } from './ScreenBar';
import { pathOfView } from '../../lib/viewAddress';
import { AddonToaster } from '../addons/AddonActions';
import { NoticesBarEnd, NoticesProvider, NoticesScreen, useNoticesShared } from '../NoticesBell';
import { NOTIFICATION_WORDS } from '../../lib/notices';
import { HELD_MEDIA_SELECTOR, holdMedia, pageHold, releaseMedia } from '../../lib/pageHold';
import { useHideDeviceBar } from '../../hooks/useBarHidden';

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
   * The view a view's address names (/movies, /watchlist, …, 2.C6), the
   * initial section. Defaults to 'home'.
   */
  initialSection?: string;
  /** A page of an addon's, at its own address: shown in the frame until a
   *  view of the rail or a tab is chosen. */
  page?: FramePage;
}

export function ChinoApp(props: ChinoAppProps = {}) {
  // One list of notifications for the bell, its panel and its screen.
  return (
    <NoticesProvider>
      <Frame {...props} />
    </NoticesProvider>
  );
}

function Frame({ initialSearchQuery, initialSection, page }: ChinoAppProps) {
  const { screen: onNotices, viewChosen, closeScreen: closeNotices } = useNoticesShared();
  const [activeSection, setActiveSection] = useState(
    page ? NO_VIEW : initialSearchQuery !== undefined ? 'search' : initialSection ?? 'home',
  );
  const onPage = framePage(page, activeSection);

  // A view has an address of its own (2.C6, lib/viewAddress.ts): choosing
  // it pushes that address, so a reload, a link or back lands on it, and
  // leaves the search's (/search?q=…) or an addon's page's address behind.
  // pushState is enough: the inner state has already advanced; a step back
  // mounts the shell again on the address it goes to (App.tsx).
  //
  // With the notifications' screen open, the view at the address shown
  // closes it - one step back - and another view is pushed on top of the
  // screen's step, so back comes to the screen again (lib/noticesScreen.ts).
  const changeSection = (s: string) => {
    setActiveSection(s);
    const to = pathOfView(s);
    if (to === null) {
      closeNotices();
      return;
    }
    const path = stripBase(window.location.pathname);
    const samePlace = path === to && !window.location.search;
    // The entry says it was reached from the app, so a screen's back arrow
    // steps back to it (settings on a phone, 2.C5).
    viewChosen(samePlace, () => window.history.pushState(inAppEntry(), '', toApp(to)));
  };

  // Settings on a phone: the back arrow and its name in place of the bar,
  // the tabs stay (docs/chino, the frame, 2.4.1; 2.C5). Its entry keeps how
  // it was reached, so the arrow goes back to the screen it was opened
  // from, or home where it was opened from elsewhere.
  const onSettings = !onPage && activeSection === 'settings';
  useLayoutEffect(() => {
    if (onSettings) markEntry();
  }, [onSettings]);
  // The notifications on a phone: a screen of its own, the back arrow,
  // "notifications" and mark all read in place of the bar, the tabs
  // staying (docs/chino, notifications 15.4; 15.C6).
  const screenBar = onNotices
    ? (
        <ScreenBar onBack={closeNotices} focusBack>
          <h1 className={`${SCREEN_BAR.name} shrink-0`}>{NOTIFICATION_WORDS.name}</h1>
          <NoticesBarEnd />
        </ScreenBar>
      )
    : onPage
    ? onPage.bar
    : onSettings
      ? (
          <ScreenBar onBack={leavePage}>
            <h1 className={SCREEN_BAR.name}>{SETTINGS_WORDS.heading}</h1>
          </ScreenBar>
        )
      : null;

  // The page under the notifications' screen stays, out of reach: no
  // focus, nothing read out, until the screen closes.
  // What played on it is paused, and played on from there when the screen
  // closes; what was paused stays paused (lib/pageHold.ts). Zap's cards
  // hold themselves, through the same hold.
  const mainRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const main = mainRef.current;
    main?.toggleAttribute('inert', onNotices);
    if (!onNotices || !main) return;
    const held = holdMedia(main.querySelectorAll<HTMLMediaElement>(HELD_MEDIA_SELECTOR));
    pageHold.set(true);
    return () => {
      pageHold.set(false);
      releaseMedia(held);
    };
  }, [onNotices]);

  // While the notifications' screen shows, no view is current.
  const shownView = onNotices ? NO_VIEW : activeSection;
  // Zap has no bar of what plays on another device (14.7.2).
  useHideDeviceBar(shownView === 'zap');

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
      <ChinoSidebar activeSection={shownView} onSectionChange={changeSection} />

      <div className="flex-1 flex flex-col overflow-hidden">
        {/* The header stays mounted, its bell and search with it: a phone
            shows the screen's own bar in its place. */}
        <div className={screenBar ? 'hidden md:block' : undefined}>
          <Header onSettings={() => changeSection('settings')} onHome={() => changeSection('home')} view={shownView} />
        </div>
        {screenBar}

        {/* Below md, the room the phone's bottom bar covers: its 56 px
            and the home indicator's inset under it (index.css). The bar of
            the person's other devices stands over that: the content ends
            above it (14.7.2). */}
        <div className="relative mb-[var(--chino-device-bar)] flex-1 min-h-0 flex flex-col">
          <main className="flex-1 overflow-y-auto pb-[var(--chino-bottom-bar)] md:pb-0" ref={mainRef}>
            {/* p-4 (1rem) on all breakpoints so the section content
                lines up with the search bar's px-4 (1rem) in Header —
                no jog between header content and main content edges. */}
            <div className="p-4">
              {renderSection()}
            </div>
          </main>
          {/* The notifications' screen over the page, which stays as it
              is under it - its scroll, its rows - for when the screen
              closes (15.C6). */}
          {onNotices ? (
            <div className="absolute inset-0 z-30 overflow-y-auto bg-chino-bg pb-[var(--chino-bottom-bar)]">
              <NoticesScreen />
            </div>
          ) : null}
        </div>

        <ChinoMobileNav activeSection={shownView} onSectionChange={changeSection} />
      </div>
      {/* The toasts of an addon's actions, there before the first (19.7),
          and gone with the page: a view of the rail or a tab takes them. */}
      {onPage ? <AddonToaster /> : null}
    </div>
  );
}
