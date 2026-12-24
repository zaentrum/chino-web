import { useEffect, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import type { KatalogItem } from './useItems';
import { useStreamToken } from './useStreamToken';
import { markClock } from './useWatchedToggle';
import { readSimilar } from '../lib/similarItems';

/**
 * Fetch "more like this" recommendations for a single catalogue item.
 * Backed by chino-api `/api/v1/items/{id}/similar` → katalog-api's
 * shared-genre + shared-cast score (tracker #115).
 *
 * Returns an empty array (not an error) when nothing scored above
 * zero — the caller should hide the row in that case. Errors are
 * swallowed silently because the row is a non-essential addition to
 * the detail page; surfacing a banner would be a regression vs. the
 * previous detail-page behaviour where the row didn't exist at all.
 * `loading` turns false when a read is answered, never for one stopped to
 * ask again: the page's addon sections wait for it.
 */
export function useSimilarItems(itemId: string | undefined, limit = 12) {
  const auth = useAuth();
  const streamToken = useStreamToken();
  const [items, setItems] = useState<KatalogItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!itemId || auth.isLoading || !auth.isAuthenticated) return;
    const ctrl = new AbortController();
    setLoading(true);
    const askedAt = markClock();
    void readSimilar<KatalogItem>((path, init) => fetch(path, init), itemId, limit, auth.user?.access_token ?? '', ctrl.signal).then(
      (found) => {
        // A read stopped to ask again (a new token) settles nothing: the row
        // stays as it is, and still loading, until the read after it is
        // answered (lib/similarItems.ts).
        if (found === null) return;
        // Same stream-token swap as useItems / useItem: encode the
        // long-lived stream token in poster/backdrop URLs so the
        // browser doesn't refetch the row's posters on every OIDC
        // silent renewal.
        const enc = streamToken ? encodeURIComponent(streamToken) : '';
        setItems(
          found.map((it) => ({
            ...it,
            askedAt,
            poster_url: it.poster_url && enc ? `${it.poster_url}?stream=${enc}` : it.poster_url,
            backdrop_url: it.backdrop_url && enc ? `${it.backdrop_url}?stream=${enc}` : it.backdrop_url,
          })),
        );
        setLoading(false);
      },
    );
    return () => ctrl.abort();
  }, [itemId, limit, auth.isAuthenticated, auth.isLoading, streamToken]);

  return { items, loading };
}
