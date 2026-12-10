import { useEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import {
  BLOCKS_AFTER_MS,
  askContent,
  contentPath,
  shownFor,
  type ContentRead,
  type Place,
  type Shown,
} from '../lib/contributionContent';
import type { Contribution } from '../lib/contributions';
import { acceptLanguage } from '../lib/people';
import { tabMayWrite } from '../auth/tabAccount';

// A contribution's content, for the place that shows it
// (lib/contributionContent.ts): asked of portal-api when the place opens and
// when its values change, kept while the place shows and no longer (19.8).
// An answer to values the place no longer has is dropped: its read is
// stopped, and what it answers shows nowhere (askContent).

const LOADING: ContentRead = { phase: 'loading' };

/**
 * What a place shows of contribution `c`, with the values it hands over, and
 * "try again". Asked with the tab's bearer - only one of the tab's account
 * (tabMayWrite) - and the person's languages; a page shows its blocks after
 * 0.4 seconds, and a group in search is left out after 3 seconds without an
 * answer.
 */
export function useContributionContent(
  c: Pick<Contribution, 'addon' | 'addonTitle' | 'key' | 'template'>,
  values: Readonly<Record<string, string>>,
  place: Place,
): { shown: Shown; retry: () => void } {
  const auth = useAuth();
  // The bearer of the moment, read when a read goes: a renewed sign-in asks
  // nothing again.
  const bearerNow = useRef<string | null>(null);
  bearerNow.current = auth.user?.access_token ?? null;
  const signedIn = !!bearerNow.current;
  const [read, setRead] = useState<ContentRead>(LOADING);
  const [waited, setWaited] = useState(false);
  const [asked, setAsked] = useState(0);
  // One read for one address: the template, the addon, the key and the values.
  const address = `${c.template} ${contentPath(c, values)}`;

  useEffect(() => {
    setRead(LOADING);
    setWaited(false);
    const bearer = bearerNow.current;
    if (!bearer || !tabMayWrite(bearer)) return;
    let live = true;
    const timer = window.setTimeout(() => {
      if (live) setWaited(true);
    }, BLOCKS_AFTER_MS);
    // A group in search not answered within 3 seconds is left out: its read
    // stops, and a later answer shows nothing (19.5.1).
    const languages = acceptLanguage(typeof navigator === 'undefined' ? [] : navigator.languages);
    const stop = askContent((path, init) => fetch(path, init), c, values, place, bearer, languages, window, setRead);
    return () => {
      live = false;
      stop();
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, signedIn, asked]);

  return { shown: shownFor(place, read, c.addonTitle, waited), retry: () => setAsked((n) => n + 1) };
}
