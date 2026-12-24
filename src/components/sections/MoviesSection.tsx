import { useEffect, useRef, useState } from 'react';
import { MediaCard } from '../MediaCard';
import { BrowseFilters, type BrowseQuery } from '../BrowseFilters';
import { LoadingState } from '../LoadingState';
import { CouldntLoad } from '../CouldntLoad';
import { couldntLoad } from '../../lib/loadFailure';
import { endOfList } from '../../lib/paging';
import { BROWSE_GRID, BROWSE_HEADING, BROWSE_HEADINGS } from '../../lib/chromeWords';
import { usePagedItems } from '../../hooks/useItems';
import { offeredFilter, timesLine } from '../../lib/mostWatched';
import { mostWatchedOffered } from '../../lib/runtimeConfig';

const PAGE_SIZE = 48;

export function MoviesSection() {
  const [kept, setFilter] = useState<BrowseQuery>({});
  const filter = offeredFilter(kept, mostWatchedOffered());
  const { items, loading, error, hasMore, loadMore, retry } = usePagedItems('movie', PAGE_SIZE, filter);

  // IntersectionObserver-driven infinite scroll. The sentinel sits at
  // the bottom of the grid; whenever it enters the viewport we
  // request the next page. rootMargin pre-loads ~one viewport of
  // content before the user actually hits the bottom so scrolling
  // feels continuous.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) loadMore();
        }
      },
      { rootMargin: '600px 0px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [loadMore]);

  return (
    <div>
      <h1 className={BROWSE_HEADING}>{BROWSE_HEADINGS.movie}</h1>
      <BrowseFilters value={filter} onChange={setFilter} />
      {items.length === 0 && loading ? (
        <LoadingState variant="full" />
      ) : items.length === 0 && error ? (
        // Not "No movies match": nothing could be asked.
        <CouldntLoad title={couldntLoad('the movies')} error={error} onRetry={retry} />
      ) : items.length === 0 ? (
        <p className="text-chino-muted">No movies match the current filters.</p>
      ) : (
        <>
          <div className={BROWSE_GRID}>
            {items.map((it) => (
              <MediaCard
                key={it.id}
                id={it.id}
                title={it.title}
                image={it.poster_url || ''}
                year={it.year ? String(it.year) : undefined}
                rating={it.rating ? it.rating.toFixed(1) : undefined}
                type="movie"
                watchedAt={it.watched_at}
                read={it}
                times={timesLine(filter.sort, 'movie', it.times_watched)}
              />
            ))}
          </div>
          {/* Sentinel + lazy-load footer */}
          <div ref={sentinelRef} className="h-1" aria-hidden />
          {error ? (
            <div className="mt-6 flex justify-center">
              <CouldntLoad title={couldntLoad('more movies')} error={error} onRetry={retry} />
            </div>
          ) : hasMore ? (
            <div className="mt-6 flex justify-center">
              <LoadingState />
            </div>
          ) : (
            <div className="mt-6 text-center text-xs text-chino-muted">
              {endOfList(items.length, 'movies')}
            </div>
          )}
        </>
      )}
    </div>
  );
}
