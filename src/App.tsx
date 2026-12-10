import { useEffect, useState } from 'react';
import { stripBase } from './lib/basepath';
import { AuthGate } from './auth/AuthGate';
import { ChinoApp } from './components/chino/ChinoApp';
import { ExtraPlayerPage, PlayerPage } from './components/PlayerPage';
import { DetailPage } from './components/DetailPage';
import { PersonPage } from './components/PersonPage';
import { ProfilePage } from './components/ProfilePage';
import { InstallHint } from './components/InstallHint';
import { UpdateAvailable } from './components/UpdateAvailable';
import { AddonPageRoute } from './components/addons/AddonPage';
import { addonPageRoute } from './lib/addonPages';

// Tiny pathname-based router. A handful of top-level routes plus the SPA
// root:
//   /player/:id    full-screen video player
//   /trailer/:itemId/:extraId  a title's trailer (an extra) in that player, without its progress
//   /i/:id         movie / show detail page
//   /person/:id    person / filmography surface
//   /search?q=…    search results
//   /watchlist     the lists-aware watchlist surface (#110)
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

  // Deep-link straight into the Watchlist section inside the shell so
  // the sidebar / header stay present and a refresh / shared link lands
  // on the lists view.
  if (path === '/watchlist' || path === '/watchlist/') {
    return <ChinoApp initialSection="watchlist" />;
  }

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
    const onPop = () => setRoute((was) => ({
      path: stripBase(window.location.pathname),
      search: window.location.search,
      pops: was.pops + 1,
    }));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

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
      {/* h-full so ChinoApp's `size-full` has a sized parent — without
          it the sidebar collapses to content height and the bottom-
          anchored settings cell rides up next to the nav. */}
      <div key={routeKey} className="h-full">{pickRoute(route.path, route.search)}</div>
      {!onPlayer ? <InstallHint /> : null}
      <UpdateAvailable />
    </AuthGate>
  );
}
