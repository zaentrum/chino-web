import { useId, useState } from 'react';
import { dayWords, type Watched } from '../lib/viewings';

/** The newest days that stand by themselves (change 6.C30). */
const SHOWN_DAYS = 3;

/**
 * How many times, and under that the days, newest first (change 6.C27), of a
 * movie, a show or an episode. The days stand side by side and wrap, each one
 * whole. Of more than three, the three newest and "and 12 more" (change 6.C30):
 * on a title's page a button that opens all of them in a box of limited
 * height, which scrolls inside itself, and closes it again as "show less"; in
 * an episode row text alone. Between the count and the days, a line of its own
 * for all accounts (change 6.C29), which stands alone where this account has
 * no viewing. Nothing with neither.
 */
export function WatchedDays({
  watched,
  words,
  allAccounts,
  opens = false,
  className = '',
}: {
  watched: Watched | null | undefined;
  /** "watched 3 times", or a show's "watched through 2 times". */
  words: (count: number) => string;
  /** "all accounts: 5 times"; left out where the server says no number. */
  allAccounts?: string;
  /** A title's page, where the rest of the days opens. */
  opens?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const countId = useId();
  const daysId = useId();
  const own = watched && watched.count > 0 ? watched : null;
  if (!own && !allAccounts) return null;

  const days = own?.days ?? [];
  const rest = Math.max(days.length - SHOWN_DAYS, 0);
  const boxed = opens && open && rest > 0;
  const list = (
    <ul
      id={daysId}
      // The box takes the focus, so the arrow keys scroll it; it is named by
      // the count above it.
      tabIndex={boxed ? 0 : undefined}
      aria-labelledby={boxed ? countId : undefined}
      className={`text-chino-muted tabular-nums ${
        boxed
          ? 'my-1 w-fit min-w-[12rem] max-h-[8.5rem] overflow-y-auto overscroll-contain border border-chino-border bg-chino-surface px-3 py-2'
          : 'flex flex-wrap gap-x-4'
      }`}
    >
      {(boxed ? days : days.slice(0, SHOWN_DAYS)).map((day, i) => (
        // A title watched twice on a day names it twice.
        <li key={i} className="whitespace-nowrap">
          {dayWords(day)}
        </li>
      ))}
    </ul>
  );

  return (
    <div className={className}>
      {own ? (
        <p id={countId} className="text-chino-text">
          {words(own.count)}
        </p>
      ) : null}
      {allAccounts ? <p className="text-chino-text">{allAccounts}</p> : null}
      {!own ? null : rest === 0 ? (
        list
      ) : (
        // One wrapper and one button, open or closed: the focus stays on it.
        <div className={boxed ? '' : 'flex flex-wrap gap-x-4'}>
          {list}
          {opens ? (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={boxed}
              aria-controls={daysId}
              // 24 px to a pointer, in a line that stays as high as the days'.
              className="-my-0.5 py-0.5 whitespace-nowrap text-chino-accent hover:underline"
            >
              {boxed ? 'show less' : `and ${rest} more`}
            </button>
          ) : (
            <p className="whitespace-nowrap text-chino-muted">{`and ${rest} more`}</p>
          )}
        </div>
      )}
    </div>
  );
}
