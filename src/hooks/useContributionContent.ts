import { useCallback, useEffect, useRef, useState } from 'react';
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
import { afterReread, followRows, type FollowedRows } from '../lib/contributionActions';
import { readsAgain, thingsOf, toldOnRead, type ReadsAgain, type WithProgress } from '../lib/contributionProgress';
import { acceptLanguage } from '../lib/people';
import { tabMayWrite } from '../auth/tabAccount';

// A contribution's content, for the place that shows it
// (lib/contributionContent.ts): asked of portal-api when the place opens and
// when its values change, kept while the place shows and no longer (19.8).
// An answer to values the place no longer has is dropped: its read is
// stopped, and what it answers shows nowhere (askContent).

const LOADING: ContentRead = { phase: 'loading' };

export interface Told {
  said: string;
  at: number;
}

/** The rows a read shows, followed from `before`; none for any other content. */
function rowsOf(read: ContentRead, before: FollowedRows | null): FollowedRows {
  return followRows(before, read.phase === 'answered' && read.content.template === 'list' ? read.content.items : []);
}

/** The rows or the page a read shows, with their progresses; null for none. */
function thingsShown(read: ContentRead, rows: FollowedRows) {
  return read.phase === 'answered' ? thingsOf(read.content, () => [...rows.keys]) : null;
}

/** Whether the page is seen: not a tab in the background, not minimised. */
const pageSeen = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/**
 * What a place shows of contribution `c`, with the values it hands over;
 * "try again"; and `reread`, which reads the content again after an action
 * while what shows stays, until the new answer is in (19.7): a read again
 * that failed changes nothing, one that answers 404 is the contribution
 * gone; `then` is called once it came to something. Asked with the tab's
 * bearer - only one of the tab's account (tabMayWrite) - and the person's
 * languages; a page shows its blocks after 0.4 seconds, and a group in
 * search is left out after 3 seconds without an answer.
 */
export function useContributionContent(
  c: Pick<Contribution, 'addon' | 'addonTitle' | 'key' | 'template'>,
  values: Readonly<Record<string, string>>,
  place: Place,
): { shown: Shown; retry: () => void; reread: (then?: () => void) => void; told: Told } {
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
  // A read again after an action, under way: stopped by a new read, another
  // address, and the place going.
  const again = useRef<(() => void) | null>(null);
  const stopAgain = () => {
    again.current?.();
    again.current = null;
  };
  const latest = useRef({ c, values, place });
  latest.current = { c, values, place };
  // A read again while something is on its way (19.8): stopped by a read
  // again after an action - which reads the same, later - and the place going.
  const poll = useRef<{ stop: () => void; settled: () => void } | null>(null);
  const stopPoll = (settle: boolean) => {
    const p = poll.current;
    poll.current = null;
    p?.stop();
    if (settle) p?.settled();
  };
  const pacer = useRef<ReadsAgain | null>(null);
  // What a screen reader is told once a page read again, and the how-many-th
  // time it is told something, so that the same words are heard again.
  const [told, setTold] = useState<Told>({ said: '', at: 0 });

  useEffect(() => {
    stopAgain();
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
      stopAgain();
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, signedIn, asked]);

  const reread = useCallback((then?: () => void) => {
    const bearer = bearerNow.current;
    if (!bearer || !tabMayWrite(bearer)) {
      then?.();
      return;
    }
    stopAgain();
    stopPoll(true);
    const { c: now, values: with_, place: at } = latest.current;
    const languages = acceptLanguage(typeof navigator === 'undefined' ? [] : navigator.languages);
    again.current = askContent((path, init) => fetch(path, init), now, with_, at, bearer, languages, window, (next) => {
      again.current = null;
      setRead((before) => afterReread(before, next));
      then?.();
    });
    // The address is the content's: a read again is of the content that shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  // A page that shows a progress reads itself again while it is seen, at
  // the pace of what it shows (lib/contributionProgress.ts readsAgain).
  useEffect(() => {
    if (place !== 'page') return;
    const pace = readsAgain(
      window,
      (settled) => {
        const bearer = bearerNow.current;
        // An action's read again is under way: it reads the same.
        if (again.current || !bearer || !tabMayWrite(bearer)) {
          settled();
          return;
        }
        const { c: now, values: with_, place: at } = latest.current;
        const languages = acceptLanguage(typeof navigator === 'undefined' ? [] : navigator.languages);
        const stop = askContent((path, init) => fetch(path, init), now, with_, at, bearer, languages, window, (next) => {
          poll.current = null;
          setRead((before) => afterReread(before, next));
          settled();
        });
        poll.current = { stop, settled };
      },
      pageSeen(),
    );
    pacer.current = pace;
    const onVisibility = () => pace.seen(pageSeen());
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      pace.stop();
      stopPoll(false);
      pacer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, signedIn, asked, place]);

  // What shows sets the pace, from now; and what changed is told.
  const before = useRef<ContentRead>(LOADING);
  useEffect(() => {
    const rowsBefore = rowsOf(before.current, null);
    const now = thingsShown(read, rowsOf(read, rowsBefore));
    pacer.current?.shown(now);
    const was = thingsShown(before.current, rowsBefore);
    before.current = read;
    if (place !== 'page' || !was || !now) return;
    const locale = typeof navigator === 'undefined' ? undefined : navigator.languages?.[0] ?? navigator.language;
    const said = toldOnRead(was, now, locale);
    if (said.length > 0) setTold((last) => ({ said: said.join('. '), at: last.at + 1 }));
  }, [read, place]);

  return { shown: shownFor(place, read, c.addonTitle, waited), retry: () => setAsked((n) => n + 1), reread, told };
}
