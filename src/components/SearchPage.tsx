import { useRef } from 'react';
import { MediaCard } from './MediaCard';
import { PersonAvatar } from './PersonAvatar';
import { useSearch } from '../hooks/useSearch';
import { useGroupWords, useSearchPosterWidth } from '../hooks/useSearchGroups';
import { toApp } from '../lib/basepath';
import { searchGroups, searchHasWords, searchHeadline } from '../lib/search';
import { ExtensionSlot } from './ExtensionSlot';
import { SearchGroups } from './addons/SearchGroups';
import { useContributions, useContributionsKnown } from '../hooks/useContributions';
import { oldButtonsShow } from '../lib/searchGroups';
import { FailureDetails, shownCase, useSignInAgain } from './CouldntLoad';
import { TRY_AGAIN, canTryAgain, caseOf, failureReason, failureStatus } from '../lib/loadFailure';
import { RotateCw } from 'lucide-react';

interface SearchPageProps {
  query: string;
}

/**
 * Search results: one search of the catalog, `/api/v1/search?q=…`
 * (useSearch). The server ranks films and series together by how they match
 * the query (the title is the query, begins with it, holds its words, then
 * typos; a plot only when no title matched), and the page renders its order
 * as-is, in one grid: no re-ranking, no films-then-series.
 *
 * Under the titles sits a "Cast & crew" section from the same search:
 * matching people with their portrait (initials without one), their name and
 * a "· N titles" credit count. Tapping a person opens the Person surface.
 * Where only people match, they stand at the top (lib/search.ts
 * searchGroups).
 *
 * After the library's results stand the groups of the server's addons
 * (SearchGroups, lib/searchGroups.ts), and where nothing matched, an addon's
 * buttons under them.
 */
export function SearchPage({ query }: SearchPageProps) {
  // Sixty titles ranked together; a server without the search is asked its
  // thirty films and thirty series of the query, as before.
  const search = useSearch(query, { limit: 60, people: 12, perType: 30 });

  const items = search.data?.items ?? [];
  const loading = search.loading;
  // A catalog that is DOWN and a catalog with no match are not the same thing,
  // and rendering them identically is how a total search outage looked like a
  // library that simply did not have the film — for weeks.
  const catalogError = search.error;

  const peopleList = search.data?.people ?? [];
  const total = items.length;

  // People count as results too, so the headline does not say "No results"
  // above a "Cast & crew" card.
  const headline = searchHeadline({
    query,
    titles: total,
    people: peopleList.length,
    loading,
    failed: !!catalogError,
  });

  // The titles first, the people under them; a group with nothing found is
  // left out.
  const groups = searchGroups({ titles: total, people: peopleList.length });

  const openPerson = (id: string) => {
    window.location.assign(toApp(`/person/${encodeURIComponent(id)}`));
  };

  // The groups of the server's addons are asked with the same words, a
  // quarter of a second after the last key, from the second character on;
  // their cards are as wide as the titles' posters.
  const groupWords = useGroupWords(query);
  // The old buttons of search.empty go where an addon adds a group (19.C22).
  const { contributions } = useContributions();
  const oldButtons = oldButtonsShow(contributions, useContributionsKnown());
  const page = useRef<HTMLDivElement>(null);
  const posterWidth = useSearchPosterWidth(page);

  // With nothing typed there is no search page: the page stays as it was
  // (9.C9; App.tsx opens home at the search's address without words).
  if (!searchHasWords(query)) return null;

  return (
    <div ref={page}>
      {/* A search that couldn't be made says so in its heading, in the mono
          face of an empty state's title, with the reason and try again
          (docs/chino, playback: when a page couldn't load). */}
      <h1 className={`text-2xl font-semibold ${catalogError && !loading ? 'font-mono mb-3' : 'mb-6'}`}>{headline}</h1>

      <>
          {groups.map((group, i) =>
            group === 'titles' ? (
              // Titles — rendered in server order. The room under them is
              // there only where the people follow.
              <div
                key={group}
                className={`grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4${i < groups.length - 1 ? ' mb-8' : ''}`}
              >
                {items.map((it) => (
                  <MediaCard
                    key={`${it.type}-${it.id}`}
                    id={it.id}
                    title={it.title}
                    image={it.poster_url || ''}
                    year={it.year ? String(it.year) : undefined}
                    rating={it.rating ? it.rating.toFixed(1) : undefined}
                    type={it.type === 'series' ? 'series' : 'movie'}
                    watchedAt={it.watched_at}
                    read={it}
                  />
                ))}
              </div>
            ) : (
              // Cast & crew — people matching the query, under the titles;
              // at the top where no title matched.
              <section key={group} className="mb-8">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-chino-muted mb-3">
                  Cast &amp; crew
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {peopleList.map((p) => {
                    const credits = p.credits ?? 0;
                    const count = `· ${credits} title${credits === 1 ? '' : 's'}`;
                    return (
                      <button
                        key={p.id}
                        onClick={() => openPerson(p.id)}
                        // One name for the card: the portrait's alt text is the
                        // name too, and would otherwise be read twice.
                        aria-label={`${p.name} ${count}`}
                        className="flex items-center gap-3 p-3 rounded-lg bg-chino-surface hover:bg-chino-surface-2 transition-colors text-left"
                      >
                        <PersonAvatar name={p.name} src={p.profile_url} size={48} />
                        <div className="min-w-0">
                          <div className="text-chino-text font-medium truncate">{p.name}</div>
                          <div className="text-sm text-chino-muted">{count}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ),
          )}

          {/* Say the catalog is unreachable rather than implying the title
              does not exist — and do NOT offer to acquire something we simply
              could not look up. */}
          {!loading && catalogError ? <SearchFailed error={catalogError} onRetry={search.retry} /> : null}

          {/* The groups of the server's addons, after the library's own
              results and before an addon's buttons (docs/chino, addons in
              the apps, 19.5.1): asked with the same words, and shown when
              they are answered, never holding the library's back. */}
          <SearchGroups words={groupWords} libraryDone={!loading} cardWidth={posterWidth} />

          {/* No titles matched: an addon's buttons of the old slot
              search.empty - only on a server where no addon adds a group to
              search (19.C22, lib/searchGroups.ts oldButtonsShow). */}
          {!loading && !catalogError && total === 0 && peopleList.length === 0 && oldButtons ? (
            <ExtensionSlot slot="search.empty" vars={{ q: query }} />
          ) : null}
      </>
    </div>
  );
}

/** Under the heading of a search that couldn't be made: why, and try again.
 *  The heading is the title ("couldn't search for …"). Not a live region:
 *  it isn't read out when it appears (the design system's empty states). */
function SearchFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const signIn = useSignInAgain(caseOf(error, 'list') === 'signed-out', onRetry);
  const kind = shownCase(caseOf(error, 'list'), signIn);
  if (!kind) return null;
  const reason = failureReason(kind);
  return (
    <div className="flex flex-col items-start gap-3">
      {reason ? <p className="text-sm text-chino-muted">{reason}</p> : null}
      {canTryAgain(kind) ? (
        <button
          type="button"
          onClick={onRetry}
          className="h-12 px-5 inline-flex items-center gap-2 bg-chino-accent hover:brightness-110 text-chino-bg font-mono font-medium text-sm"
        >
          <RotateCw className="w-4 h-4" aria-hidden />
          {TRY_AGAIN}
        </button>
      ) : null}
      {/* A column aligned at the start: what "details" opens starts at its
          left edge, never centred on the narrow summary and cut off. */}
      <FailureDetails status={failureStatus(error)} align="start" />
    </div>
  );
}
