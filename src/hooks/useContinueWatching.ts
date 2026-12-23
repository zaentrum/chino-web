import { useCallback, useEffect, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import type { KatalogItem } from './useItems';
import { useStreamToken } from './useStreamToken';
import { useCatalogGen } from './useCatalogEvents';
import { useMarks } from './useWatchedToggle';
import { dismissProgress } from '../lib/continueWatching';

export interface ContinueWatchingEntry extends KatalogItem {
  position_sec: number;
  duration_sec: number;
  // Set by chino-api when the underlying item is an episode of a
  // series — carries the parent series' title so the card can show
  // "Show — S01E05 — Episode title".
  series_title?: string;
  season_number?: number;
  episode_number?: number;
  // The last episode number of a file that holds several: the row is the
  // file's, under its first episode (chino-api).
  episodeEnd?: number;
  // True when chino-api substituted this row for a *finished* episode
  // — i.e. it's the next episode in the series, not something the
  // user has actually started. The home page renders these in a
  // separate "Next Up" rail with no progress bar.
  up_next?: boolean;
}

export interface UseContinueWatching {
  items: ContinueWatchingEntry[] | null;
  /**
   * Remove an item from Continue Watching by stamping its saved
   * position at the end of the timeline, as a dismiss (lib/continueWatching):
   * chino-api's feed drops a title finished by its one rule (its last 5 %
   * or 2 minutes) — movies are dropped, episodes are replaced by the
   * series' next-up card — and leaves a dismissed one unwatched, where it
   * marks a title saved at its end watched otherwise. We ride on the
   * /progress endpoint the player uses.
   */
  dismiss: (id: string) => void;
}

/**
 * Fetch the user's recently-watched items (server joins
 * playback_progress with katalog metadata). Items are ordered most-
 * recently-watched first; only ones with > 30 s of progress and not
 * yet at the end are returned.
 *
 * `enabled` (default true) lets a caller opt out of the fetch entirely
 * — the detail page passes false once the item is known to be a movie,
 * where the feed has no consumer. When disabled the hook still runs
 * (hooks rules), but the effect skips the network call and `items`
 * stays / resets to null.
 */
export function useContinueWatching(opts?: { enabled?: boolean }): UseContinueWatching {
  const enabled = opts?.enabled ?? true;
  const auth = useAuth();
  const streamToken = useStreamToken();
  const gen = useCatalogGen(); // live refresh
  const marks = useMarks(); // a mark takes rows off, and a show's many
  const [items, setItems] = useState<ContinueWatchingEntry[] | null>(null);

  useEffect(() => {
    if (!enabled) {
      // No fetch while disabled; null mirrors the "not loaded" state so
      // consumers don't render stale rows from an earlier enabled phase.
      setItems(null);
      return;
    }
    if (auth.isLoading || !auth.isAuthenticated) return;
    const ctrl = new AbortController();
    fetch('/api/v1/me/continue-watching', {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${auth.user?.access_token ?? ''}` },
    })
      .then((r) => {
        if (!r.ok) throw new Error(`continue watching ${r.status}`);
        return r.json();
      })
      .then((j) => {
        const enc = streamToken ? encodeURIComponent(streamToken) : '';
        const list = (j.items ?? []) as ContinueWatchingEntry[];
        // Mirror useItems(): rewrite artwork URLs with the long-lived
        // stream token so silent renews don't refetch the row.
        setItems(
          list.map((it) => ({
            ...it,
            poster_url: it.poster_url && enc ? `${it.poster_url}?stream=${enc}` : it.poster_url,
            backdrop_url: it.backdrop_url && enc ? `${it.backdrop_url}?stream=${enc}` : it.backdrop_url,
          })),
        );
      })
      .catch(() => {
        // A read that failed, or that a newer one took over, says nothing:
        // the rows stay. Empty only where nothing was read yet.
        if (!ctrl.signal.aborted) setItems((prev) => prev ?? []);
      });
    return () => ctrl.abort();
  }, [enabled, auth.isAuthenticated, auth.isLoading, streamToken, gen, marks]);

  const dismiss = useCallback(
    (id: string) => {
      const token = auth.user?.access_token ?? '';
      // Optimistic: drop the row immediately so the card disappears even
      // if the POST is slow. On failure we leave the optimistic state
      // alone — the row is still on the server, the next page load will
      // bring it back if the dismiss didn't land.
      setItems((prev) => (prev ? prev.filter((it) => it.id !== id) : prev));
      const target = items?.find((it) => it.id === id);
      // duration_sec from the server is the authoritative timeline length;
      // its end is finished by the server's rule. A day where the row never
      // recorded a duration (live items, mis-scanned files).
      fetch(`/api/v1/items/${encodeURIComponent(id)}/progress`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(dismissProgress(target?.duration_sec)),
        keepalive: true,
      }).catch(() => undefined);
    },
    [auth.user?.access_token, items],
  );

  return { items, dismiss };
}
