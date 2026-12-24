import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { postMark, viewerZone, type MarkOutcome } from '../lib/markDay';

/** Counts the marks made and taken off on this page: what shows watched
 *  state adds it to its read's deps and reads again. */
export function useMarks(): number {
  const [marks, setMarks] = useState(0);
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent<{ kind?: string }>).detail?.kind === 'watched') setMarks((n) => n + 1);
    };
    window.addEventListener('chino:flag-changed', onChange);
    return () => window.removeEventListener('chino:flag-changed', onChange);
  }, []);
  return marks;
}

/** The presses the server has taken on this page, of any item. */
let takes = 0;

/** A read notes this as it is asked: see MarkRead. */
export const markClock = () => takes;

/** What was read of an item: `askedAt` is markClock() when it was asked,
 *  none where a mark stops a read under way and asks again (useMarks). */
export interface MarkRead {
  askedAt?: number;
}

interface Presses {
  id: string;
  seq: number;
  /** The presses not yet answered, oldest first. */
  pending: { seq: number; watched: boolean; atOnce: boolean }[];
  /** The newest press the server took, null once a later read says it. */
  taken: boolean | null;
  takenSeq: number;
  /** markClock() once it was taken: a read asked before cannot know it. */
  takenAt: number;
}

const unpressed = (id: string): Presses => ({ id, seq: 0, pending: [], taken: null, takenSeq: 0, takenAt: 0 });

/** The newest press that counts: one still on its way that shows at once
 *  and is newer than the last one taken, else that one. */
function showing(s: Presses): boolean | null {
  const coming = s.pending.filter((p) => p.atOnce && p.seq > s.takenSeq).pop();
  return coming ? coming.watched : s.taken;
}

/**
 * What a surface shows of an item's mark over what it read: `shown`, null
 * while that stands. `press` sends a mark or unmark, showing it `atOnce` or
 * only when taken. A refused press stops being shown, so once every press is
 * answered it shows the newest one the server took. Another `id` starts
 * over; a new `read` says what the server has, under the presses still on
 * their way - unless it was asked before the newest press was taken.
 */
export function useShownMark(id: string, read?: MarkRead) {
  const [shown, setShown] = useState<boolean | null>(null);
  const state = useRef(unpressed(id));
  useEffect(() => {
    if (state.current.id !== id) state.current = unpressed(id);
    if ((read?.askedAt ?? Infinity) >= state.current.takenAt) state.current.taken = null;
    setShown(showing(state.current));
  }, [id, read]);
  const press = useCallback(async (watched: boolean, atOnce: boolean, send: () => Promise<MarkOutcome>) => {
    const s = state.current;
    const mine = { seq: ++s.seq, watched, atOnce };
    s.pending.push(mine);
    setShown(showing(s));
    const outcome = await send();
    s.pending.splice(s.pending.indexOf(mine), 1);
    // An older press answered late does not undo a newer one.
    if (outcome === 'marked' && mine.seq > s.takenSeq) {
      s.taken = watched;
      s.takenSeq = mine.seq;
      s.takenAt = ++takes;
    }
    if (state.current === s) setShown(showing(s));
    return outcome;
  }, []);
  return { shown, press };
}

/**
 * Returns `toggle(itemId, watched, day?)`, the mutator that flips the
 * server-side watched_history row for the current user. Unlike
 * useWatchlist/useLikes, this hook does NOT keep a flat id set —
 * per-item watched state already arrives stamped on the catalogue
 * payload (`watched_at`), so consumers seed local state from that and
 * just call this hook to push the change.
 *
 * Marking may be given the day it was watched ("YYYY-MM-DD", 16.C30); with
 * none it is Today, as it always was. It answers 'future' when the server
 * refused the day as later than today, else 'marked'. Taking a mark off asks
 * nothing.
 *
 * Broadcasts a `chino:flag-changed` event with kind="watched" so
 * other surfaces (Continue Watching, Recently added) can refetch if
 * they care. A mark or unmark that didn't go (refused, or never answered)
 * answers 'failed' and broadcasts nothing: the caller leaves it as it was.
 */
export function useWatchedToggle() {
  const auth = useAuth();
  return useCallback(
    async (itemId: string, watched: boolean, day: string | null = null): Promise<MarkOutcome> => {
      const token = auth.user?.access_token;
      if (!token || !itemId) return 'marked';
      let outcome: MarkOutcome = 'marked';
      if (watched) {
        outcome = await postMark(fetch, token, itemId, day, viewerZone());
      } else {
        try {
          const res = await fetch(`/api/v1/me/items/${encodeURIComponent(itemId)}/watched`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) outcome = 'failed';
        } catch {
          outcome = 'failed';
        }
      }
      if (outcome !== 'marked') return outcome;
      window.dispatchEvent(new CustomEvent('chino:flag-changed', { detail: { kind: 'watched' } }));
      return outcome;
    },
    [auth.user?.access_token],
  );
}
