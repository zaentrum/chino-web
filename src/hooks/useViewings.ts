import { useEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { viewerZone } from '../lib/markDay';
import { viewingsPath, type Viewings } from '../lib/viewings';
import { useCatalogGen } from './useCatalogEvents';

/**
 * The viewings of a movie or a show (change 6.C27), one request for the whole
 * page. Read again after a mark, a mark again or an unmark on the page, and
 * with the rest of the page (useCatalogGen: playing may have added one).
 * null while there is nothing to say, as with a server that does not have the
 * route yet (404). `itemId` undefined asks nothing.
 */
export function useViewings(itemId: string | undefined): Viewings | null {
  const auth = useAuth();
  const gen = useCatalogGen();
  // A renewed sign-in alone is no reason to ask again.
  const token = useRef<string | undefined>(undefined);
  token.current = auth.user?.access_token;
  const [marks, setMarks] = useState(0);
  const [answer, setAnswer] = useState<{ id: string; data: Viewings | null } | null>(null);

  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent<{ kind?: string }>).detail?.kind === 'watched') setMarks((n) => n + 1);
    };
    window.addEventListener('chino:flag-changed', onChange);
    return () => window.removeEventListener('chino:flag-changed', onChange);
  }, []);

  useEffect(() => {
    if (!itemId || auth.isLoading || !auth.isAuthenticated) return;
    const ctrl = new AbortController();
    fetch(viewingsPath(itemId, viewerZone()), {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token.current ?? ''}` },
    })
      .then(async (r) => {
        if (r.status === 404) return setAnswer({ id: itemId, data: null });
        // Any other failure says nothing, and leaves what was read before.
        if (!r.ok) return;
        const data = (await r.json()) as Viewings;
        if (!ctrl.signal.aborted) setAnswer({ id: itemId, data });
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [itemId, auth.isAuthenticated, auth.isLoading, gen, marks]);

  return answer && answer.id === itemId ? answer.data : null;
}
