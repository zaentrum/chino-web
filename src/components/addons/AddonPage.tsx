import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ChinoApp } from '../chino/ChinoApp';
import { AddonContent } from './AddonContent';
import { AddonBlocks, AddonFailed } from './AddonParts';
import { readContributionsAgain, useContributions, useContributionsKnown } from '../../hooks/useContributions';
import { backStep, barName, markedEntry, pageLookup, type AddonRoute, type PageEntry, type PageLookup } from '../../lib/addonPages';
import { BLOCKS_AFTER_MS, blocksAfter } from '../../lib/contributionContent';
import { BASE_NOSLASH, toApp } from '../../lib/basepath';

// An addon's page at its own address (docs/chino, addons in the apps, 19.5.3
// to 19.5.5): a page of the addon's own - rows of cards, or a list - or a
// page for one thing, inside the frame. It keeps the rail and the tabs, none
// of them current; on a computer the header stays and the page is headed by
// the addon's name and its title, or by the addon's name over a page for one
// thing; on a phone the back arrow and those names take the bar's place.
// A reload, a link or back brings the person to it, as the address names the
// page and the values that opened it (lib/addonPages.ts).
//
// The page is looked up in the person's list of the connected server. While
// the list is still asked for, it waits as a page loads; where the server
// can't be reached, it couldn't load. Once the list is known without it, or
// its read answers that it is gone - switched off, or the addon removed - the
// app goes back one step, and the list is asked again, so the page leaves
// the menu (19.12).

/** The address the document was loaded at. */
const LOADED_AT = window.location.pathname;

/** What the page's entry says of the way it was reached (lib/addonPages.ts). */
function pageEntry(): PageEntry {
  return {
    state: window.history.state,
    referrer: document.referrer,
    here: window.location.href,
    base: BASE_NOSLASH,
    loadedAt: LOADED_AT,
    navigation: (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type ?? null,
    entries: window.history.length,
  };
}

/** One step back, where the entry before the page's is a page of the app;
 *  else home in place of the page's entry, so neither a page that is gone
 *  nor one opened from elsewhere is come back to. */
function leave(): void {
  if (backStep(pageEntry()) === 'back') window.history.back();
  else window.location.replace(toApp('/'));
}

function useLookup(route: AddonRoute): PageLookup {
  const { contributions } = useContributions();
  const known = useContributionsKnown();
  return pageLookup(contributions, route, known);
}

/** The page at `route`, in the frame. Its entry keeps how it was reached
 *  the first time it shows, before anything on it can leave. */
export function AddonPageRoute({ route }: { route: AddonRoute }) {
  useLayoutEffect(() => {
    const marked = markedEntry(pageEntry());
    if (marked) window.history.replaceState(marked, '');
  }, []);
  return <ChinoApp page={{ bar: <AddonPageBar route={route} />, body: <AddonPageBody route={route} /> }} />;
}

/** A phone's bar while the page shows: the back arrow, and the addon's name
 *  and the page's title - the addon's name alone over a page for one
 *  thing. From a computer's size on the frame's header stays. */
function AddonPageBar({ route }: { route: AddonRoute }) {
  const lookup = useLookup(route);
  const c = lookup.shows === 'page' ? lookup.contribution : null;
  const named = c ? barName(c) : null;
  // One line: where it is too narrow, the addon's name is cut before the
  // page's title.
  const look = 'min-w-0 flex font-mono text-lg font-semibold text-chino-fg whitespace-nowrap';
  const name = named ? (
    <>
      <span className={named.title ? 'min-w-[3rem] truncate' : 'min-w-0 truncate'}>{named.addon}</span>
      {named.title ? (
        <>
          <span className="shrink-0 whitespace-pre"> · </span>
          <span className="shrink-0 max-w-[60%] truncate">{named.title}</span>
        </>
      ) : null}
    </>
  ) : null;
  return (
    <div className="md:hidden shrink-0 h-[var(--chino-header)] pt-[var(--chino-safe-top)] px-2 flex items-center gap-2 bg-chino-bg border-b border-chino-border">
      <button
        type="button"
        onClick={leave}
        aria-label="Back"
        title="Back"
        className="shrink-0 w-12 h-12 flex items-center justify-center text-chino-text hover:text-chino-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan"
      >
        <ArrowLeft className="w-5 h-5" aria-hidden />
      </button>
      {c ? c.slot === 'detail' ? <p className={look}>{name}</p> : <h1 className={look}>{name}</h1> : null}
    </div>
  );
}

/** What the page shows, by its lookup; and the step back once it is gone. */
function AddonPageBody({ route }: { route: AddonRoute }) {
  const lookup = useLookup(route);
  const left = useRef(false);
  const gone = useCallback(() => {
    if (left.current) return;
    left.current = true;
    readContributionsAgain();
    leave();
  }, []);
  useEffect(() => {
    if (lookup.shows === 'gone') gone();
  }, [lookup.shows, gone]);

  switch (lookup.shows) {
    case 'page': {
      const c = lookup.contribution;
      return (
        <AddonContent
          key={`${c.addon}/${c.key}`}
          contribution={c}
          values={lookup.values}
          place="page"
          navigates
          acts
          inFrame
          onGone={gone}
        />
      );
    }
    case 'waiting':
      return <ListWaited detail={Object.keys(route.values).length > 0} />;
    case 'failed':
      return <AddonFailed reason={lookup.reason} onRetry={readContributionsAgain} />;
    case 'gone':
      return null;
  }
}

/** A page whose list is still asked for: nothing for 0.4 seconds, then the
 *  blocks of a page loading - of a page for one thing where the address
 *  holds values, else of rows. */
function ListWaited({ detail }: { detail: boolean }) {
  const [waited, setWaited] = useState(false);
  useEffect(() => blocksAfter(window, BLOCKS_AFTER_MS, () => setWaited(true)), []);
  return waited ? <AddonBlocks template={detail ? 'detail' : 'rows'} /> : null;
}
