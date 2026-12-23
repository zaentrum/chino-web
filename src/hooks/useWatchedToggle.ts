import { useCallback, useEffect, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { postMark, viewerZone, type MarkOutcome } from '../lib/markDay';

/** Counts the marks made and taken off on this page: what shows watched
 *  state adds it to its read's deps and reads again. */
export function useMarks(): number {
  const [marks, setMarks] = useState(0);
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent<{ kind?: string }>).detail?.kind === 'watched') setMarks((n) => n + 1);
    };
    window.addEventListener('chino:flag-changed', onChange);
    return () => window.removeEventListener('chino:flag-changed', onChange);
  }, []);
  return marks;
}

/**
 * Returns `toggle(itemId, watched, day?, show?)`, the mutator that flips the
 * server-side watched_history row for the current user. Unlike
 * useWatchlist/useLikes, this hook does NOT keep a flat id set —
 * per-item watched state already arrives stamped on the catalogue
 * payload (`watched_at`), so consumers seed local state from that and
 * just call this hook to push the change.
 *
 * Marking may be given the day it was watched ("YYYY-MM-DD", 16.C30); with
 * none it is Today, as it always was. It answers 'future' when the server
 * refused the day as later than today, else 'marked'. Taking a mark off asks
 * nothing.
 *
 * Broadcasts a `chino:flag-changed` event with kind="watched" so
 * other surfaces (Continue Watching, Recently added) can refetch if
 * they care. Network errors are swallowed — the optimistic UI flip
 * stays; a stale view will resolve on the next page load. A `show`'s mark or
 * unmark that didn't go answers 'failed' and broadcasts nothing (6.C28): the
 * caller leaves it as it was.
 */
export function useWatchedToggle() {
  const auth = useAuth();
  return useCallback(
    async (itemId: string, watched: boolean, day: string | null = null, show = false): Promise<MarkOutcome> => {
      const token = auth.user?.access_token;
      if (!token || !itemId) return 'marked';
      let outcome: MarkOutcome = 'marked';
      if (watched) {
        outcome = await postMark(fetch, token, itemId, day, viewerZone(), show);
      } else {
        try {
          const res = await fetch(`/api/v1/me/items/${encodeURIComponent(itemId)}/watched`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
          if (show && !res.ok) outcome = 'failed';
        } catch {
          // Swallow — caller handles UI optimism.
          if (show) outcome = 'failed';
        }
      }
      if (outcome !== 'marked') return outcome;
      window.dispatchEvent(new CustomEvent('chino:flag-changed', { detail: { kind: 'watched' } }));
      return outcome;
    },
    [auth.user?.access_token],
  );
}
