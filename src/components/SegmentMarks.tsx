import { clockTime } from '../lib/clock';

// The marked parts of a title on a seek bar, as the player draws them and as
// the full controls of another device have them (spec/chino/casting.md
// 14.7.4). Chapters are not spans: the player draws them as ticks of its own.

export interface Segment {
  kind: string;
  start_ms: number;
  end_ms: number;
  label?: string;
}

const COLOURS: Readonly<Record<string, string>> = {
  intro: '#58A6FF',
  credits: '#F2B233',
  recap: '#2EA043',
  sponsor: '#F85149',
};

/** A span per segment over a track of `duration` seconds; the track places
 *  them. */
export function SegmentSpans({ segments, duration }: { segments: readonly Segment[]; duration: number }) {
  return (
    <>
      {segments.map((s, i) => {
        const left = Math.max(0, Math.min(100, (s.start_ms / 1000 / duration) * 100));
        const width = Math.max(0, Math.min(100 - left, ((s.end_ms - s.start_ms) / 1000 / duration) * 100));
        return (
          <span
            key={`seg-${i}`}
            data-segment={s.kind}
            title={`${s.kind} ${clockTime(s.start_ms / 1000)}–${clockTime(s.end_ms / 1000)}`}
            className="absolute top-0 h-full opacity-90"
            style={{ left: `${left}%`, width: `${width}%`, background: COLOURS[s.kind] ?? '#58A6FF' }}
          />
        );
      })}
    </>
  );
}
