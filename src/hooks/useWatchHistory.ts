import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import type { KatalogItem } from './useItems';
import { useStreamToken } from './useStreamToken';
import { okOrThrow } from '../lib/loadFailure';
import {
  HISTORY_PAGE,
  freshHistory,
  historyKey,
  monthItemsPath,
  monthItems,
  monthsFailed,
  monthsLoaded,
  monthsToRefresh,
  refreshOffsets,
  softLoaded,
  monthsPath,
  nextOffset,
  pageFailed,
  pageLoaded,
  pageRequested,
  retryMonth,
  viewerZone,
  type HistoryKind,
  type HistoryState,
  type MonthCount,
} from '../lib/historyMonths';

/** One viewing, as chino-api lists it: the catalogue item and when it was
 *  finished. */
export interface WatchHistoryEntry extends KatalogItem {
  // This viewing's own id (16.C31): what a change of day or a delete names.
  viewing_id?: number;
  // RFC3339 stamp of the viewing, in the offset of the zone the page sent
  // ("2026-11-05T21:30:00+01:00"): its date is the day shown. A title watched
  // again is listed again, once for each viewing, so `id` is not unique here.
  watched_at?: string | null;
  // Episode coordinates - present when type === 'episode'. parent_id points
  // at the series, whose title is NOT inlined here: the page resolves it.
  season_number?: number;
  episode_number?: number;
  parent_id?: string;
  // The last episode of a file that holds several (lib/episodeFiles.ts).
  episodeEnd?: number;
}

const asError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

/**
 * The watch history by month (docs/chino, 16.5.1, change 16.C29): the months
 * newest first with their counts for the chosen kind, and the entries of the
 * months `openFor` names for them. A month's entries are asked for only once it is open (an
 * expanded month in an expanded year), page by page for a long one, each month
 * on its own: one that fails keeps the others, and `retry` asks again for that
 * month only. The viewer's time zone goes with every request. A change of the
 * choice starts afresh.
 */
export function useWatchHistoryByMonth(kind: HistoryKind, openFor: (months: MonthCount[]) => string[]) {
  const auth = useAuth();
  const streamToken = useStreamToken();
  const token = auth.user?.access_token ?? '';
  const ready = !auth.isLoading && auth.isAuthenticated;
  const zone = useMemo(viewerZone, []);
  const key = historyKey(kind, zone);
  const [state, setState] = useState<HistoryState<WatchHistoryEntry>>(() => freshHistory(key));
  const [attempt, setAttempt] = useState(0);
  // The start the page is in, and the pages on their way ("generation|month|offset").
  const generation = useRef(0);
  const inFlight = useRef(new Set<string>());
  const view = state.key === key ? state : freshHistory<WatchHistoryEntry>(key);

  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    const gen = ++generation.current;
    inFlight.current.clear();
    setState(freshHistory(key, gen));
    fetch(monthsPath(kind, zone), { signal: ctrl.signal, headers: { Authorization: `Bearer ${token}` } })
      .then((r) => okOrThrow(r).json())
      .then((j) => setState((s) => monthsLoaded(s, key, gen, (j.months ?? []) as MonthCount[])))
      .catch((e) => {
        if (!ctrl.signal.aborted) setState((s) => monthsFailed(s, key, gen, asError(e)));
      });
    return () => ctrl.abort();
    // The bearer is read at fetch time: a silent renewal needs no new start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key, attempt]);

  // What is open and not yet in is asked for: when the months are known, when
  // a month is expanded, and for the next page once one has landed.
  useEffect(() => {
    const gen = generation.current;
    if (!ready || view.generation !== gen) return;
    for (const month of view.months ? openFor(view.months) : []) {
      const offset = nextOffset(view, month);
      if (offset === null) continue;
      const id = `${gen}|${month}|${offset}`;
      if (inFlight.current.has(id)) continue;
      inFlight.current.add(id);
      setState((s) => pageRequested(s, key, gen, month));
      fetch(monthItemsPath(kind, zone, month, HISTORY_PAGE, offset), {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((r) => okOrThrow(r).json())
        .then((j) => {
          inFlight.current.delete(id);
          setState((s) => pageLoaded(s, key, gen, month, offset, (j.items ?? []) as WatchHistoryEntry[], HISTORY_PAGE));
        })
        .catch((e) => {
          inFlight.current.delete(id);
          setState((s) => pageFailed(s, key, gen, month, asError(e)));
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, view, openFor]);

  // A soft reload (16.C31): reads the months with their counts and the open
  // months' viewings again and puts them in together - no skeleton, nothing
  // collapsed. A failure leaves the page as it is.
  const latest = useRef({ view, openFor });
  latest.current = { view, openFor };
  const reload = useCallback(async () => {
    const gen = generation.current;
    const headers = { Authorization: `Bearer ${token}` };
    try {
      const months = ((await okOrThrow(await fetch(monthsPath(kind, zone), { headers })).json()).months ?? []) as MonthCount[];
      const { view: v, openFor: open } = latest.current;
      const refreshed: Record<string, WatchHistoryEntry[]> = {};
      await Promise.all(
        monthsToRefresh(v, open(months)).map(async (month) => {
          const items: WatchHistoryEntry[] = [];
          for (const offset of refreshOffsets(v.rows[month]?.items.length ?? 0, HISTORY_PAGE)) {
            const page = ((await okOrThrow(await fetch(monthItemsPath(kind, zone, month, HISTORY_PAGE, offset), { headers })).json()).items ?? []) as WatchHistoryEntry[];
            items.push(...page);
            if (page.length < HISTORY_PAGE) break;
          }
          refreshed[month] = items;
        }),
      );
      setState((s) => softLoaded(s, key, gen, months, refreshed));
    } catch {
      /* the page stays as it was */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, zone, key, token]);

  const retryMonthAgain = useCallback((month: string) => setState((s) => retryMonth(s, month)), []);
  const retryAll = useCallback(() => setAttempt((n) => n + 1), []);

  const enc = streamToken ? encodeURIComponent(streamToken) : '';
  const entries = useCallback(
    (month: string): WatchHistoryEntry[] =>
      // One row for each viewing, as chino-api counts them: none is folded into another.
      monthItems(view, month).map((it) => ({
        ...it,
        poster_url: it.poster_url && enc ? `${it.poster_url}?stream=${enc}` : it.poster_url,
        backdrop_url: it.backdrop_url && enc ? `${it.backdrop_url}?stream=${enc}` : it.backdrop_url,
      })),
    [view, enc],
  );

  return {
    /** Every month of the history with its count, newest first; null until chino-api has answered. */
    months: view.months,
    /** Why the months couldn't load. */
    error: view.error,
    /** A month's entries in, so far. */
    entries,
    /** A month's entries still on their way. */
    loading: (month: string) => view.rows[month]?.loading === true,
    /** Why a month couldn't load, or null. */
    failure: (month: string) => view.rows[month]?.failed ?? null,
    retryMonth: retryMonthAgain,
    retry: retryAll,
    /** Reads it again without starting over (16.C31). */
    reload,
    /** The months as this start first got them: what the expansion is kept for. */
    base: view.base ?? view.months,
  };
}
