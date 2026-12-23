import { LOADING_NAME } from '../lib/playerStatus';

/** Grey rows in the shape of the history (16.8) while it loads. */
export function HistorySkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" className="bg-chino-surface border border-chino-border-2 divide-y divide-chino-border-2">
      <span className="sr-only">{LOADING_NAME}</span>
      {Array.from({ length: Math.max(1, rows) }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2 animate-pulse" aria-hidden>
          <div className="shrink-0 w-11 h-11 bg-chino-surface-2" />
          <div className="h-14 aspect-[2/3] bg-chino-surface-2 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/2 bg-chino-surface-2" />
            <div className="h-3 w-1/4 bg-chino-surface-2" />
          </div>
        </div>
      ))}
    </div>
  );
}
