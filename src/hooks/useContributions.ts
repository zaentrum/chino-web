import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from 'react-oidc-context';
import {
  CONTRIBUTIONS_LIST_URL,
  CONTRIBUTIONS_POLL_MS,
  contributionsStore,
  listHeaders,
  type ContributionsState,
  type ListAnswer,
  type ListKnown,
} from '../lib/contributions';
import { acceptLanguage } from '../lib/people';
import { subjectOf } from '../lib/streamTokenCache';
import { extensionsOffered } from '../lib/runtimeConfig';
import { tabMayWrite } from '../auth/tabAccount';
import { storedAccessToken } from '../auth/storedSignIn';

// What the server's addons add to the app, in this tab (lib/contributions.ts):
// the store is the tab's, its copy the browser's, its requests portal-api's
// /api/portal/contributions/chino.

/** The tab's bearer, as the provider last gave it to the reader. */
let bearer: string | null = null;

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The person's languages, sent with every call (19.9). */
function languages(): string {
  return acceptLanguage(typeof navigator === 'undefined' ? [] : navigator.languages);
}

async function fetchList(b: string, tag: string | null): Promise<ListAnswer> {
  const r = await fetch(CONTRIBUTIONS_LIST_URL, { headers: listHeaders(b, tag, languages()) });
  if (r.status === 304) return { status: 304 };
  if (r.status !== 200) return { status: r.status };
  let body: unknown = null;
  try {
    body = await r.json();
  } catch {
    // An answer that couldn't be read is a read that failed.
    return { status: 0 };
  }
  return { status: 200, tag: r.headers.get('ETag') ?? '', body };
}

const store = contributionsStore({
  offered: extensionsOffered,
  bearer: () => bearer,
  mayRead: (b) => tabMayWrite(b),
  browserSubject: () => subjectOf(storedAccessToken()),
  fetch: fetchList,
  local: typeof window === 'undefined' ? null : localStore(),
});

// Another tab of this browser kept the list, or its account left.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => store.heard(e.key, e.newValue));
}

/**
 * Asks for the list once the person is signed in, when the tab is shown
 * again, and every five minutes while it is shown (19.8); nothing where the
 * server doesn't say `features.extensions`, and a copy kept from before it
 * stopped saying it goes. Once, for the whole app (AuthGate).
 */
export function useContributionsReading(): void {
  const auth = useAuth();
  const signedIn = !auth.isLoading && auth.isAuthenticated;
  bearer = auth.user?.access_token ?? null;
  useEffect(() => {
    if (!signedIn) return;
    void store.read();
    if (!extensionsOffered()) return;
    const shown = () => document.visibilityState === 'visible';
    // Five minutes from the last read: a tab shown again reads, and the
    // next timed read is five minutes after.
    let timer = 0;
    const every = () => {
      window.clearInterval(timer);
      timer = window.setInterval(() => {
        if (shown()) void store.read();
      }, CONTRIBUTIONS_POLL_MS);
    };
    every();
    const onShow = () => {
      if (!shown()) return;
      void store.read();
      every();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [signedIn]);
}

/** The list of what the server's addons add, for the tab's account: drawn at
 *  once from the copy, and corrected by each answer. */
export function useContributions(): ContributionsState {
  return useSyncExternalStore(store.subscribe, store.state);
}

/** What the tab knows of the list now: waiting for its first answer,
 *  answered, the server out of reach, or no list offered. */
export function useContributionsKnown(): ListKnown {
  return useSyncExternalStore(store.subscribe, store.known);
}

/** Whether the browser's sign-in is the tab's account now: a page the tab
 *  loads then stays with it (19.5.6, a notice's page). */
export function browserIsTabAccount(): boolean {
  return store.browserIsTab();
}

/** Asks for the list again now: a page of an addon's that is gone leaves
 *  the menu (19.12). */
export function readContributionsAgain(): void {
  void store.read();
}

/** The account of `accessToken` leaves this browser - signed out, or
 *  deleted: its list goes, in every tab. */
export function forgetContributions(accessToken: string | null | undefined): void {
  store.forget(subjectOf(accessToken));
}
