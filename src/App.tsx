import { useEffect, useState } from 'react';
import { stripBase, toApp } from './lib/basepath';
import { searchHasWords } from './lib/search';
import { AuthGate } from './auth/AuthGate';
import { PlaybackSettingsSync } from './hooks/usePlaybackSettings';
import { ChinoApp } from './components/chino/ChinoApp';
import { ExtraPlayerPage, PlayerPage } from './components/PlayerPage';
import { DetailPage } from './components/DetailPage';
import { PersonPage } from './components/PersonPage';
import { ProfilePage } from './components/ProfilePage';
import { WatchHistoryRoute } from './components/WatchHistoryPage';
import { isHistoryPath } from './lib/historyMonths';
import { DeviceBar } from './components/DeviceBar';
import { InstallHint } from './components/InstallHint';
import { UpdateAvailable } from './components/UpdateAvailable';
import { AddonPageRoute } from './components/addons/AddonPage';
import { addonPageRoute } from './lib/addonPages';
import { viewOfPath } from './lib/viewAddress';
import { browserNoticesHistory } from './lib/noticesScreen';
import { browserControlsHistory } from './lib/controlsStep';
import { IN_APP, takePages } from './lib/openInPage';

// Tiny pathname-based router. A handful of top-level routes plus the SPA
// root:
//   /player/:id    full-screen video player
//   /trailer/:itemId/:extraId  a title's trailer (an extra) in that player, without its progress
//   /i/:id         movie / show detail page
//   /person/:id    person / filmography surface
//   /search?q=…    search results
//   /me/history    the watch history, a page in the shell (16.C29)
//   /movies /shows /watchlist /zap /settings  a view, in the shell (2.C6)
//   /addon/:addon/:key?…  an addon's page, or its page for one thing with the values that opened it, in the shell
//   *              the ChinoApp shell (home / movies / shows / etc.)
function pickRoute(path: string, search: string) {
  const playerM = path.match(/^\/player\/([^/]+)\/?$/);
  if (playerM) return <PlayerPage itemId={decodeURIComponent(playerM[1])} />;

  const trailerM = path.match(/^\/trailer\/([^/]+)\/([^/]+)\/?$/);
  if (trailerM) {
    return <ExtraPlayerPage itemId={decodeURIComponent(trailerM[1])} extraId={decodeURIComponent(trailerM[2])} />;
  }

  const detailM = path.match(/^\/i\/([^/]+)\/?$/);
  if (detailM) return <DetailPage itemId={decodeURIComponent(detailM[1])} />;

  const personM = path.match(/^\/person\/([^/]+)\/?$/);
  if (personM) return <PersonPage personId={decodeURIComponent(personM[1])} />;

  if (path === '/me' || path === '/me/') return <ProfilePage />;
  // The watch history, a page of its own in the shell, opened from the avatar's menu.
  if (isHistoryPath(path)) return <WatchHistoryRoute />;

  // A view's own address (2.C6, lib/viewAddress.ts): movies, shows,
  // watchlist, zap and settings inside the shell, so a reload, a link or
  // back lands on the view; home is the root, below.
  const view = viewOfPath(path);
  if (view && view !== 'home') return <ChinoApp initialSection={view} />;

  // An addon's page, inside the shell (docs/chino, addons in the apps,
  // 19.5.3 to 19.5.5): its address names the page and the values that
  // opened it, so a reload, a link or back lands on it.
  const addonPage = addonPageRoute(path, search);
  if (addonPage) return <AddonPageRoute route={addonPage} />;

  if (path === '/search') {
    // Search lives INSIDE the ChinoApp shell so the sidebar, header
    // and the search input itself remain visible while the user is
    // looking at results. ChinoApp picks 'search' as the active
    // section when initialSearchQuery is non-undefined.
    const q = new URLSearchParams(search).get('q') ?? '';
    // With nothing typed there is no search page (docs/chino, search 9.8;
    // 9.C9): the app's first page, home, at its own address.
    if (!searchHasWords(q)) {
      window.history.replaceState(window.history.state, '', toApp('/'));
      return <ChinoApp />;
    }
    return <ChinoApp initialSearchQuery={q} />;
  }

  return <ChinoApp />;
}

export function App() {
  // Track pathname + search in state so a browser Back / Forward
  // navigation re-renders the right route (#151). Previously pickRoute
  // ran once at mount; in-page navigations (`window.location.assign`)
  // trigger a full reload so they were fine, but Back/Forward fires
  // `popstate` without a reload, which left the wrong page mounted —
  // the user would click back from /i/X and the player stayed on
  // screen until they hard-reloaded.
  //
  // Each step back or forward counts (`pops`): a view of the rail pushes an
  // entry without telling the route, so back from it lands on the same
  // address the route still holds - an addon's page, say - and only a count
  // that moves mounts that page again, rather than leaving the view on
  // screen under the page's address.
  const [route, setRoute] = useState(() => ({
    path: stripBase(window.location.pathname),
    search: window.location.search,
    pops: 0,
  }));
  useEffect(() => {
    const onPop = () => {
      // Only the notifications' screen, or the controls of another device,
      // came or went, at the same address: the page under it stays as it is
      // (lib/noticesScreen.ts, lib/controlsStep.ts). Each counts every step.
      const notices = browserNoticesHistory().popped();
      const controls = browserControlsHistory().popped();
      if (notices || controls) return;
      setRoute((was) => ({
        path: stripBase(window.location.pathname),
        search: window.location.search,
        pops: was.pops + 1,
      }));
    };
    window.addEventListener('popstate', onPop);
    // The controls' history is asked at the page's start, now that its steps
    // are heard: a page loaded on their step takes it back at once.
    browserControlsHistory();
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // A player that is opened without a load (lib/openInPage.ts): an entry of
  // its own, or the one it has where the page shows that address already.
  useEffect(
    () =>
      takePages((path) => {
        const mount = () => setRoute((was) => ({ path, search: '', pops: was.pops + 1 }));
        const own = stripBase(window.location.pathname) === path;
        // The controls of another device close with the page: their step
        // makes way, or back would stop on it for nothing.
        const controls = browserControlsHistory();
        if (own) window.history.replaceState(window.history.state, '', toApp(path));
        else if (controls.isStep()) {
          window.history.replaceState({ [IN_APP]: true }, '', toApp(path));
          controls.replaced();
        } else window.history.pushState({ [IN_APP]: true }, '', toApp(path));
        mount();
        return own ? mount : () => window.history.back();
      }),
    [],
  );

  // The InstallHint is iOS-only and self-suppresses on the player
  // page (we don't want a banner over the video) by checking the
  // pathname inside the component? Simpler: skip it for /player/* (and a
  // trailer, which plays in the player too).
  const onPlayer = route.path.startsWith('/player/') || route.path.startsWith('/trailer/');
  // React's key forces a full remount when crossing route boundaries.
  // Without it, the PlayerPage's hls.js + <video> would persist across
  // a Back navigation to /i/X (DetailPage doesn't know to tear them
  // down), holding the stream connection open and confusing the
  // audio focus on mobile.
  const routeKey = `${route.pops} ${route.path}${route.search}`;
  return (
    <AuthGate>
      <PlaybackSettingsSync />
      {/* h-full so ChinoApp's `size-full` has a sized parent — without
          it the sidebar collapses to content height and the bottom-
          anchored settings cell rides up next to the nav. */}
      <div key={routeKey} className="h-full">{pickRoute(route.path, route.search)}</div>
      {/* Outside the keyed page, so a way back or forward keeps it (14.7.2). */}
      {!onPlayer ? <DeviceBar /> : null}
      {!onPlayer ? <InstallHint /> : null}
      <UpdateAvailable />
    </AuthGate>
  );
}
