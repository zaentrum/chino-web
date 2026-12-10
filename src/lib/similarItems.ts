// "More like this" on a title's page: the titles chino-api scores like it,
// GET /api/v1/items/{id}/similar (useSimilarItems). The row is a part of the
// page's own, and the sections of the server's addons wait for it to be
// answered, as it says where they stand (docs/chino, addons in the apps,
// 19.5.2): a read the page stopped, to ask again, is no answer.
//
// Pure: titleSections.test.ts runs it under node --test.

/** A fetch as the read needs it: the browser's, or a test's. */
export type SimilarFetch = (
  path: string,
  init: { signal: AbortSignal; headers: Record<string, string> },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** The address of the titles like `itemId`, `limit` at the most. */
export function similarPath(itemId: string, limit: number): string {
  return `/api/v1/items/${encodeURIComponent(itemId)}/similar?limit=${limit}`;
}

/**
 * The titles like `itemId`, as the row shows them: [] where the read failed
 * or the answer holds none - the row is left out, not an error. null where
 * the read was stopped (`signal`), as the page stops one to ask again with a
 * new token: it settles nothing, and the read asked after it does.
 */
export async function readSimilar<T>(
  fetchSimilar: SimilarFetch,
  itemId: string,
  limit: number,
  bearer: string,
  signal: AbortSignal,
): Promise<T[] | null> {
  let found: T[] = [];
  try {
    const answer = await fetchSimilar(similarPath(itemId, limit), { signal, headers: { Authorization: `Bearer ${bearer}` } });
    if (answer.ok) {
      const body = (await answer.json()) as { items?: unknown } | null;
      if (Array.isArray(body?.items)) found = body.items as T[];
    }
  } catch {
    found = [];
  }
  // Whatever a stopped read came to - an answer, an error, the stop itself -
  // it settles nothing.
  return signal.aborted ? null : found;
}
