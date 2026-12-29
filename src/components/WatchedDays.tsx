import { dayWords, type Watched } from '../lib/viewings';

/**
 * How many times, and under that every day, newest first (change 6.C27), of a
 * movie, a show or an episode. The days stand side by side and wrap, each one
 * whole, so many of them take lines, not width. Between the two, a line of its
 * own for all accounts (change 6.C29), which stands alone where this account
 * has no viewing. Nothing with neither.
 */
export function WatchedDays({
  watched,
  words,
  allAccounts,
  className = '',
}: {
  watched: Watched | null | undefined;
  /** "watched 3 times", or a show's "watched through 2 times". */
  words: (count: number) => string;
  /** "all accounts: 5 times"; left out where the server says no number. */
  allAccounts?: string;
  className?: string;
}) {
  const own = watched && watched.count > 0 ? watched : null;
  if (!own && !allAccounts) return null;
  return (
    <div className={className}>
      {own ? <p className="text-chino-text">{words(own.count)}</p> : null}
      {allAccounts ? <p className="text-chino-text">{allAccounts}</p> : null}
      {own ? (
        <ul className="flex flex-wrap gap-x-4 text-chino-muted tabular-nums">
          {(own.days ?? []).map((day, i) => (
            // A title watched twice on a day names it twice.
            <li key={i} className="whitespace-nowrap">
              {dayWords(day)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
