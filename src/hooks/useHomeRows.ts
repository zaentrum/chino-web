import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from 'react-oidc-context';
import { homeRows, patchBody, settingsHidden, type HomeRowsState } from '../lib/homeRows';
import { HttpError } from '../lib/loadFailure';
import { subjectOf } from '../lib/streamTokenCache';
import { homeRowsOffered } from '../lib/runtimeConfig';
import { tabMayWrite } from '../auth/tabAccount';

// The rows of home switched off in this tab (lib/homeRows.ts): the store is
// the tab's, its copy the browser's, its requests chino-api's
// /api/v1/me/settings.

/** The tab's bearer, as the provider last gave it to a screen. */
let bearer: string | null = null;

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The account's `home_rows_hidden` in an answer of /api/v1/me/settings. */
async function hiddenOf(r: Response): Promise<string[]> {
  if (!r.ok) throw new HttpError(r.status, 'settings');
  return settingsHidden(await r.json());
}

const store = homeRows({
  offered: homeRowsOffered,
  bearer: () => bearer,
  mayWrite: (b) => tabMayWrite(b),
  read: async (b) => hiddenOf(await fetch('/api/v1/me/settings', { headers: { Authorization: `Bearer ${b}` } })),
  save: async (b, id, show) =>
    hiddenOf(
      await fetch('/api/v1/me/settings', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${b}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(patchBody(id, show)),
      }),
    ),
  local: typeof window === 'undefined' ? null : localStore(),
});

// Another tab of this browser saved or read the choice, or its account left.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => store.heard(e.key, e.newValue));
}

export interface HomeRowsChoice extends HomeRowsState {
  /** The server keeps the choice: settings offer the group. */
  offered: boolean;
  /** A switch pressed: the row `id` shows (or not) on home. */
  press(id: string, show: boolean): void;
}

/**
 * The rows of home the tab's account switched off: drawn at once with the
 * choice as last known, and with `read` asked again as the screen opens -
 * it may have been changed on another device. A change made in settings is
 * the same store, so home follows it without a reload.
 */
export function useHomeRows(read: boolean): HomeRowsChoice {
  const auth = useAuth();
  const token = auth.user?.access_token ?? null;
  bearer = token;
  const state = useSyncExternalStore(store.subscribe, store.state);
  const offered = homeRowsOffered();
  useEffect(() => {
    if (read && token && offered) void store.read();
    // A renewed bearer asks nothing new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, !!token]);
  // Another device's change reaches this one as the app comes back to the
  // front (docs/chino, settings 16.4.8), as the screen opens above.
  useEffect(() => {
    if (!read || !token || !offered) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void store.read();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, !!token, offered]);
  // Without the feature no choice applies: every row shows.
  return { ...state, hidden: offered ? state.hidden : [], offered, press: (id, show) => void store.press(id, show) };
}

/** The account of `accessToken` leaves this browser - signed out, or
 *  deleted: its copy of the choice goes, in every tab. */
export function forgetHomeRowsChoice(accessToken: string | null | undefined): void {
  store.forget(subjectOf(accessToken));
}
