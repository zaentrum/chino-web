import { useEffect, useRef } from 'react';
import { CouldntLoad } from './CouldntLoad';
import { FadeImage } from './FadeImage';
import { HistorySkeleton } from './HistorySkeleton';
import { useMostWatchedHistory, type MostWatchedEntry } from '../hooks/useMostWatchedHistory';
import { HISTORY_WORDS, type HistoryKind } from '../lib/historyMonths';
import { lastWatched, timesWatched, type HistoryPeriod } from '../lib/historyMostWatched';
import { toApp } from '../lib/basepath';

/** The watch history's most watched (16.C32): each title once, in the
 *  server's order, loading in pages as its end comes into view. */
export function MostWatchedHistory({ kind, period }: { kind: HistoryKind; period: HistoryPeriod }) {
  const { items, error, loading, hasMore, loadMore, retry } = useMostWatchedHistory(period, kind);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) loadMore();
      },
      { rootMargin: '600px 0px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [loadMore]);

  if (items.length === 0) {
    if (error) return <CouldntLoad title={HISTORY_WORDS.failed} error={error} onRetry={retry} />;
    if (loading || hasMore) return <HistorySkeleton />;
    return <p className="font-mono text-lg font-semibold text-chino-fg">{HISTORY_WORDS.noMatch}</p>;
  }
  return (
    <>
      <ul className="bg-chino-surface border border-chino-border-2 divide-y divide-chino-border-2">
        {items.map((it) => (
          <li key={it.id}>
            <Row entry={it} />
          </li>
        ))}
      </ul>
      <div ref={sentinel} className="h-1" aria-hidden />
      {error ? (
        <CouldntLoad title={HISTORY_WORDS.failed} error={error} onRetry={retry} />
      ) : hasMore ? (
        <HistorySkeleton rows={1} />
      ) : null}
    </>
  );
}

/** Poster, title with its year, the number and the last day; it opens the
 *  title's page. */
function Row({ entry }: { entry: MostWatchedEntry }) {
  return (
    <a
      href={toApp(`/i/${encodeURIComponent(entry.id)}`)}
      className="flex items-center gap-3 px-3 py-2 hover:bg-chino-surface-2 transition-colors chino-focus-inset"
    >
      <div className="relative h-20 aspect-[2/3] overflow-hidden bg-chino-bg shrink-0">
        <FadeImage src={entry.poster_url} alt="" fallbackTitle={entry.title} className="w-full h-full object-cover" loading="lazy" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-chino-fg break-words">
          {entry.title}
          {entry.year ? <span className="ml-1.5 font-normal text-chino-muted">{entry.year}</span> : null}
        </div>
        <div className="text-xs mt-0.5 text-chino-text">{timesWatched(entry.type, entry.times_watched)}</div>
        <div className="text-xs mt-0.5 text-chino-muted">{lastWatched(entry.last_watched_at)}</div>
      </div>
    </a>
  );
}
