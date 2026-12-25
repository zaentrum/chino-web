import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/fonts.css';
import '../src/index.css';
import { getRuntimeConfig, loadRuntimeConfig } from '../src/lib/runtimeConfig';
import { keepStoredSignIn } from './oidc-stub';
import { useContributions, useContributionsReading } from '../src/hooks/useContributions';
import type { Contribution, Slot, Template } from '../src/lib/contributions';
import { AddonContent } from '../src/components/addons/AddonContent';
import type { ContentAction, ContentOpen, Place } from '../src/lib/contributionContent';
import { ChinoApp } from '../src/components/chino/ChinoApp';
import { DetailPage } from '../src/components/DetailPage';
import { AddonPageRoute } from '../src/components/addons/AddonPage';
import { addonPageRoute } from '../src/lib/addonPages';
import { viewOfPath } from '../src/lib/viewAddress';
import { browserNoticesHistory } from '../src/lib/noticesScreen';

// The harness's page: one template at a time, in the place a slot will put
// it, as the app draws it - read through the app's own hooks, from the list
// of contributions to each content and its pictures.
//
//   ?view=cards   a group in search (?words=el) and a section of cards on a title's page (?title=demo-sintel)
//   ?view=facts   a section of facts on a title's page (?title=demo-sintel)
//   ?view=rows    a page with rows of cards
//   ?view=list    a page with a list
//   ?view=detail  a page for one thing (?kind=movie&id=3)
//   &kept=1       the answers recorded after three titles were kept
//   &state=       loading, unreachable, failed, gone, empty, long or nopicture (recorded-portal.mjs)
//   &list=        a list recorded as list-<name>: discover-off, after the page discover was switched off;
//                 none, after every contribution of the sample was
//                 switched off
//   &progress=    the progresses recorded with all eight titles kept (19.C21): play, read again one after
//                 the other; or one step: start, moving, sintel-ready, waiting
//                 facts-admin, facts-person: four requests with a failed count, a last
//                 report and "more", as an admin's and as a person's list was answered
//   &action=      how an action is answered: slow, refused, too-many, gone, failed, timeout, unreachable, hang, signed-out, signed-out-same or renewal-unreachable
//   &strict=0     without React's StrictMode, whose effects run twice in development: as a build runs
//
// The app's own pages that place them, on a stand-in catalog (standin-catalog.mjs):
//
//   /search?q=el  the search page, with the groups of the server's addons after the library's results
//   /i/<id>       a title's page, with the sections of the server's addons after "More like this"
//   /addon/<addon>/<key>[?values]  an addon's page, or its page for one thing, in the frame
//
// Each has the bell in its header, with the person's notices (19.5.6).
//
// On the app's pages a card or a row leads where its open says (19.C11). On
// the templates' own views above, what a card or a row opens, and the action
// a button would run, are said at the foot of the page.

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? '';
document.cookie = `harness-state=${encodeURIComponent(params.get('state') ?? '')}; path=/`;
document.cookie = `harness-kept=${params.get('kept') === '1' ? '1' : '0'}; path=/`;
document.cookie = `harness-list=${encodeURIComponent(params.get('list') ?? '')}; path=/`;
document.cookie = `harness-action=${encodeURIComponent(params.get('action') ?? '')}; path=/`;
// A progress played (19.C21): `play` starts again from the first answer each
// time the page opens; a step pins one.
{
  const progress = params.get('progress') ?? '';
  document.cookie = `harness-progress=${encodeURIComponent(progress === 'play' ? `play-${Date.now()}` : progress)}; path=/`;
}

function first(list: readonly Contribution[], slot: Slot, template: Template): Contribution | null {
  return list.find((c) => c.slot === slot && c.template === template) ?? null;
}

function Said({ said }: { said: string }) {
  if (!said) return null;
  return (
    <output className="fixed bottom-0 inset-x-0 z-50 px-4 py-2 bg-chino-surface-2 border-t border-chino-border font-mono text-xs text-chino-muted">
      {said}
    </output>
  );
}

function InPlace({ c, place, values, say }: { c: Contribution | null; place: Place; values?: Record<string, string>; say: (s: string) => void }) {
  if (!c) return <p className="text-chino-muted">The server offers no such contribution.</p>;
  return (
    <AddonContent
      contribution={c}
      place={place}
      values={values}
      onOpen={(open: ContentOpen) => say(`opens ${JSON.stringify(open)}`)}
      onAction={(a: ContentAction) => say(`would run ${a.key} with ${JSON.stringify(a.with)}${a.confirm ? `, asking "${a.confirm}" first` : ''}`)}
      onGone={() => say('gone: the page goes back one step')}
    />
  );
}

const VIEWS: [string, string][] = [
  ['cards', 'a group in search, and a section of cards'],
  ['facts', 'a section of facts'],
  ['rows', 'a page with rows of cards'],
  ['list', 'a page with a list'],
  ['detail', 'a page for one thing'],
];
const STATES = ['', 'loading', 'unreachable', 'failed', 'gone', 'empty', 'long', 'nopicture'];
/** How an action is answered (recorded-portal.mjs): as recorded, or in another way. */
const ACTION_STATES = ['', 'slow', 'refused', 'too-many', 'gone', 'failed', 'timeout', 'unreachable', 'hang', 'signed-out', 'signed-out-same', 'renewal-unreachable'];

/** The app's own pages that place what the addons add, with the frame. */
const PAGES: [string, string][] = [
  ['/search?q=el', 'search: the library\'s results, then the groups of the addons'],
  ['/search?q=hero', 'search: nothing in the library, then the groups; no buttons of search.empty, as the sample adds a group (19.C22)'],
  ['/search?q=hero&list=none', 'search: nothing in the library, on a server where no addon adds a group: the buttons of search.empty'],
  ['/search?q=sin', "the bell: the sample's notices, two of which open its page for one thing, under open page (19.5.6)"],
  ['/search?q=sin&list=title-off', 'the bell, the page for one thing switched off: a notice that opens it only marks it read'],
  ['/i/demo-sintel?', 'a movie\'s page: "More like this", then the sections of the addons'],
  ['/i/demo-pioneer-one?', 'a series\' page without "More like this": its episodes, then the sections, last'],
  ['/i/demo-coffee-run?', 'a title without a TMDB id: the sample\'s sections take one, and none shows'],
  ['/addon/sample/discover?', 'an addon\'s page with rows of cards, in the frame; the avatar\'s menu has the pages'],
  ['/addon/sample/kept?', 'an addon\'s page with a list'],
  ['/addon/sample/title?id=3&kind=movie', 'a page for one thing, with the values that opened it, and its action'],
  ['/addon/sample/kept?progress=play', 'the list, eight titles kept, each on its way in a state of its own: it reads again every 5 seconds, then 30, as the recordings go (19.C21)'],
  ['/addon/sample/title?id=3&kind=movie&progress=play', 'Sintel on its way: the bar moves, then it is ready and the page reads no more'],
  ['/addon/sample/title?id=1&kind=movie&progress=start', 'Big Buck Bunny: its share not known, the small loader'],
  ['/addon/sample/title?id=2&kind=movie&progress=start', 'Elephants Dream: stalled, the bar grey; read every 30 seconds'],
  ['/addon/sample/title?id=4&kind=movie&progress=start', 'Tears of Steel: failed, the bar red; read no more'],
  ['/addon/sample/title?id=8&kind=series&progress=start', 'Pioneer One: a show partly there, the episodes'],
  ['/addon/sample/kept?progress=facts-admin', 'four requests as an admin sees them: the failed count, the last report and how many more asked'],
  ['/addon/sample/kept?progress=facts-person', 'the same four as a person who is not an admin sees them: no names, no "more"'],
  ['/addon/sample/title?id=11&kind=movie&progress=facts-admin', 'a request whose client stopped reporting: the term "no report" and its last report'],
  ['/addon/sample/title?id=12&kind=series&progress=facts-admin', 'a series on its way with one part failed: the term "some failed" and its failed count'],
  ['/addon/sample/discover?list=discover-off', 'a page an admin switched off: the list read without it, the app goes back one step'],
  ['/addon/sample/gone?', 'a page the server doesn\'t offer: the app goes back one step'],
  ['/settings?', 'settings, further down: the group addons, each addon with what it adds; none with list=none'],
];

function Index() {
  return (
    <div className="max-w-3xl">
      <h1 className="font-mono text-3xl font-semibold text-chino-fg mb-6">the app's pages</h1>
      <ul className="space-y-4 mb-10">
        {PAGES.map(([href, what]) => (
          <li key={href}>
            <p className="text-chino-fg">
              <a className="text-chino-accent hover:underline" href={`${href}&kept=1`}>{href.replace(/\?$/, '')}</a> - {what}
            </p>
            <p className="mt-1 font-mono text-xs text-chino-muted space-x-3">
              {href.startsWith('/settings') ? (
                // Settings read the list alone: one with no contribution in it.
                <a className="hover:text-chino-fg" href={`${href}&list=none`}>none</a>
              ) : (
                (href.startsWith('/search') ? ['loading', 'failed', 'empty', 'catalog-down'] : ['loading', 'unreachable', 'failed', 'empty', 'gone']).map((s) => (
                  <a key={s} className="hover:text-chino-fg" href={`${href}&kept=1&state=${s}`}>{s}</a>
                ))
              )}
            </p>
            {href.startsWith('/addon/sample/title') || href.startsWith('/addon/sample/kept?') ? (
              <p className="mt-1 font-mono text-xs text-chino-muted space-x-3">
                <span>its actions:</span>
                {ACTION_STATES.map((a) => (
                  // A title not kept offers keep; the list, kept, let go, which asks first.
                  <a key={a} className="hover:text-chino-fg" href={`${href}${href.includes('/kept') ? '&kept=1' : ''}&action=${a}`}>{a || 'as recorded'}</a>
                ))}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <h1 className="font-mono text-3xl font-semibold text-chino-fg mb-6">the templates of addons</h1>
      <ul className="space-y-4">
        {VIEWS.map(([v, what]) => (
          <li key={v}>
            <p className="text-chino-fg">
              <a className="text-chino-accent hover:underline" href={`?view=${v}&kept=1`}>{v}</a> - {what}
            </p>
            <p className="mt-1 font-mono text-xs text-chino-muted space-x-3">
              {STATES.filter(Boolean).map((s) => (
                <a key={s} className="hover:text-chino-fg" href={`?view=${v}&kept=1&state=${s}`}>{s}</a>
              ))}
              <a className="hover:text-chino-fg" href={`?view=${v}`}>nothing kept</a>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Harness() {
  useContributionsReading();
  const { contributions, readAt } = useContributions();
  const [said, say] = useState('');
  const words = params.get('words') ?? 'el';
  const title = params.get('title') ?? 'demo-sintel';
  let body = <Index />;
  if (view && !readAt) body = <></>;
  else if (view && contributions.length === 0) body = <p className="text-chino-muted">The server offers no contributions.</p>;
  else if (view === 'cards') {
    body = (
      <>
        <InPlace c={first(contributions, 'search.group', 'cards')} place="group" values={{ words }} say={say} />
        <InPlace c={first(contributions, 'title.section', 'cards')} place="section" values={{ title }} say={say} />
      </>
    );
  } else if (view === 'facts') {
    body = <InPlace c={first(contributions, 'title.section', 'facts')} place="section" values={{ title }} say={say} />;
  } else if (view === 'rows') {
    body = <InPlace c={first(contributions, 'page', 'rows')} place="page" say={say} />;
  } else if (view === 'list') {
    body = <InPlace c={first(contributions, 'page', 'list')} place="page" say={say} />;
  } else if (view === 'detail') {
    const values = { kind: params.get('kind') ?? 'movie', id: params.get('id') ?? '3' };
    body = <InPlace c={first(contributions, 'detail', 'detail')} place="page" values={values} say={say} />;
  }
  return (
    <main className="min-h-screen bg-chino-bg text-chino-text px-4 py-6 md:px-8 md:py-8">
      {body}
      <Said said={said} />
    </main>
  );
}

/** An app's page, as the app draws it inside its frame: the list read as
 *  AuthGate reads it. */
function AppPage() {
  useContributionsReading();
  if (location.pathname === '/search') {
    return (
      <div className="h-full">
        <ChinoApp initialSearchQuery={params.get('q') ?? ''} />
      </div>
    );
  }
  // A view at its own address (2.C6): /movies, /shows, /watchlist, /zap,
  // /settings. The harness's own page is at /.
  const view = viewOfPath(location.pathname);
  if (view && view !== 'home') {
    return (
      <div className="h-full">
        <ChinoApp initialSection={view} />
      </div>
    );
  }
  const title = location.pathname.match(/^\/i\/([^/]+)\/?$/);
  if (title) {
    return (
      <div className="h-full">
        <DetailPage itemId={decodeURIComponent(title[1])} />
      </div>
    );
  }
  // An addon's page: the harness's own words taken off its address.
  const own = new URLSearchParams(location.search);
  for (const word of HARNESS_WORDS) own.delete(word);
  const addonPage = addonPageRoute(location.pathname, own.toString());
  if (addonPage) {
    return (
      <div className="h-full">
        <AddonPageRoute route={addonPage} />
      </div>
    );
  }
  return <p className="p-4 text-chino-muted">No such page.</p>;
}

/** The app's page at the address, mounted again at each step back or
 *  forward, as App.tsx does. */
function Routed() {
  const [pops, setPops] = useState(0);
  useEffect(() => {
    const onPop = () => {
      // Only the notifications' screen came or went: the page stays.
      if (browserNoticesHistory().popped()) return;
      setPops((n) => n + 1);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return <AppPage key={pops} />;
}

/** The words of the harness's own in an address: never a value of a page's. */
const HARNESS_WORDS = ['kept', 'state', 'list', 'action', 'strict', 'progress'];

void loadRuntimeConfig().then(() => {
  const cfg = getRuntimeConfig();
  if (cfg) keepStoredSignIn(cfg.oidcIssuer, cfg.oidcClientId.web);
  const page = location.pathname === '/' ? <Harness /> : <Routed />;
  createRoot(document.getElementById('root')!).render(params.get('strict') === '0' ? page : <StrictMode>{page}</StrictMode>);
});
