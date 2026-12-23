import { useEffect, useMemo, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import type { KatalogItem } from './useItems';
import { useStreamToken } from './useStreamToken';
import { okOrThrow } from '../lib/loadFailure';
import { viewerZone, type HistoryKind } from '../lib/historyMonths';
import { MOST_WATCHED_PAGE, mostWatchedPath, type HistoryPeriod } from '../lib/historyMostWatched';
import {
  freshPaging,
  nextPageOffset,
  offsetFor,
  pageFailed,
  pageLoaded,
  pageRequested,
  pagingFor,
  type PageCursor,
  type PagingState,
} from '../lib/paging';

/** A title of the list, as chino-api ranks it. */
export interface MostWatchedEntry extends KatalogItem {
  // RFC3339, in the offset of the zone the page sent: the last viewing in the
  // period.
  last_watched_at?: string;
}

/** The watch history's most watched (16.C32) for a period and a choice, page
 *  by page; another period or choice starts afresh. */
export function useMostWatchedHistory(period: HistoryPeriod, kind: HistoryKind) {
  const auth = useAuth();
  const streamToken = useStreamToken();
  const zone = useMemo(viewerZone, []);
  const key = `${period}|${kind}|${zone}`;
  const [state, setState] = useState<PagingState<MostWatchedEntry>>(() => freshPaging(key));
  const [cursor, setCursor] = useState<PageCursor>({ key, offset: 0 });
  const [attempt, setAttempt] = useState(0);
  const offset = offsetFor(cursor, key);
  const view = pagingFor(state, key);
  // Another period or choice starts at the top, also one paged before.
  if (cursor.key !== key) setCursor({ key, offset: 0 });

  useEffect(() => {
    if (auth.isLoading || !auth.isAuthenticated) return;
    const ctrl = new AbortController();
    setState((s) => pageRequested(s, key));
    fetch(mostWatchedPath(period, kind, zone, MOST_WATCHED_PAGE, offset), {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${auth.user?.access_token ?? ''}` },
    })
      .then((r) => okOrThrow(r).json())
      .then((j) => {
        if (!ctrl.signal.aborted) setState((s) => pageLoaded(s, key, offset, (j.items ?? []) as MostWatchedEntry[], MOST_WATCHED_PAGE));
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setState((s) => pageFailed(s, key, e as Error));
      });
    return () => ctrl.abort();
    // The bearer is read at fetch time: a silent renewal needs no new start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, offset, attempt, auth.isLoading, auth.isAuthenticated]);

  const enc = streamToken ? encodeURIComponent(streamToken) : '';
  return {
    items: view.items.map((it) => (it.poster_url && enc ? { ...it, poster_url: `${it.poster_url}?stream=${enc}` } : it)),
    error: view.error,
    loading: view.loading,
    hasMore: view.hasMore,
    loadMore: () => {
      const next = nextPageOffset(state, key);
      if (next !== null) setCursor({ key, offset: next });
    },
    retry: () => setAttempt((n) => n + 1),
  };
}
