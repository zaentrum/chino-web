import { dayWords, type Watched } from '../lib/viewings';

/**
 * How many times, and under that every day, newest first (change 6.C27), of a
 * movie, a show or an episode. The days stand side by side and wrap, each one
 * whole, so many of them take lines, not width. Nothing with no viewing.
 */
export function WatchedDays({
  watched,
  words,
  className = '',
}: {
  watched: Watched | null | undefined;
  /** "watched 3 times", or a show's "watched through 2 times". */
  words: (count: number) => string;
  className?: string;
}) {
  if (!watched || !(watched.count > 0)) return null;
  return (
    <div className={className}>
      <p className="text-chino-text">{words(watched.count)}</p>
      <ul className="flex flex-wrap gap-x-4 text-chino-muted tabular-nums">
        {(watched.days ?? []).map((day, i) => (
          // A title watched twice on a day names it twice.
          <li key={i} className="whitespace-nowrap">
            {dayWords(day)}
          </li>
        ))}
      </ul>
    </div>
  );
}
