import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { clockTime } from '../lib/clock';
import { STEP_SECONDS } from '../lib/deviceAsks';
import { DEVICE_WORDS } from '../lib/deviceBarWords';
import { SegmentSpans, type Segment } from './SegmentMarks';

// The seek bar of the full controls (spec/chino/casting.md 14.7.4): the marked
// parts as the player has them, both times beside it. A drag or a click is one
// ask, sent as it ends. It runs from left to right in every language, as the
// player's does.

export function DeviceSeek({
  at,
  length,
  segments,
  item,
  disabled,
  busy,
  onSeek,
  children,
}: {
  at: number;
  length: number;
  segments: readonly Segment[];
  /** The title the bar is of: a drag begun on another is dropped. */
  item: string;
  disabled: boolean;
  /** A seek is out or waits. */
  busy: boolean;
  onSeek: (seconds: number) => void;
  /** What stands over its end: the skip button. */
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const begun = useRef<string | null>(null);
  const commit = useRef<(seconds: number) => void>(() => {});
  commit.current = (seconds) => {
    const on = begun.current;
    begun.current = null;
    setDrag(null);
    if (!disabled && (on === null || on === item)) onSeek(Math.round(seconds));
  };

  // The browser's `change`, once, as a drag ends or a click is made; React's
  // own onChange comes with every move.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const ended = () => commit.current(Number(el.value));
    el.addEventListener('change', ended);
    return () => el.removeEventListener('change', ended);
  }, []);

  const letGo = () => {
    begun.current = null;
    setDrag(null);
  };

  // A drag that ends where it began fires no `change`: as its pointer is let
  // go without one, on the slider or off it, the bar lets go too and asks
  // nothing. Where there is a `change` it comes before the timer.
  const finger = useRef<number | null>(null);
  useEffect(() => {
    let later: number | undefined;
    const up = (e: PointerEvent) => {
      if (e.pointerId !== finger.current) return;
      finger.current = null;
      later = window.setTimeout(letGo, 0);
    };
    window.addEventListener('pointerup', up);
    return () => {
      window.clearTimeout(later);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  // Left and right step as they do in the player; a held key asks for the next
  // step only once the one before is answered.
  const onKey = (e: KeyboardEvent) => {
    const step =
      e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -STEP_SECONDS : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? STEP_SECONDS : 0;
    if (!step) return;
    e.preventDefault();
    if (disabled || (e.repeat && busy)) return;
    onSeek(Math.max(0, Math.min(length, Math.round(at) + step)));
  };

  const shown = drag ?? at;
  const share = length > 0 ? Math.max(0, Math.min(1, shown / length)) : 0;
  return (
    <div className="cc-seek" dir="ltr">
      <span className="cc-time">{clockTime(shown)}</span>
      <div className="cc-track">
        <div aria-hidden className="cc-rail">
          <span className="cc-played" style={{ width: `calc(7px + (100% - 14px) * ${share.toFixed(4)})` }} />
          <SegmentSpans segments={segments} duration={length} />
        </div>
        <input
          ref={input}
          type="range"
          className="cc-range"
          min={0}
          max={Math.round(length)}
          step={1}
          value={Math.round(shown)}
          disabled={disabled}
          aria-label={DEVICE_WORDS.position}
          aria-valuetext={`${clockTime(shown)} / ${clockTime(length)}`}
          onChange={(e) => {
            begun.current ??= item;
            setDrag(Number(e.currentTarget.value));
          }}
          onPointerDown={(e) => {
            begun.current = item;
            finger.current = e.pointerId;
          }}
          onPointerCancel={letGo}
          onBlur={letGo}
          onKeyDown={onKey}
        />
      </div>
      <span className="cc-time">{clockTime(length)}</span>
      {children}
    </div>
  );
}
