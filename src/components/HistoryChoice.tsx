import { ACTION_FOCUS } from '../lib/titleActions';

/** A choice of one among a few, above the watch history: by date or most
 *  watched, all, movies or shows, and most watched's period. */
export function HistoryChoice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label?: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`shrink-0 px-3 py-1 text-xs font-mono border transition-colors ${ACTION_FOCUS} ${
            value === o.value
              ? 'bg-chino-accent border-chino-accent text-chino-bg'
              : 'bg-chino-surface border-chino-border text-chino-text hover:bg-chino-surface-2'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
