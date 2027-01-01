// What the player writes for the account while a title plays: its position
// every 10 s (what Continue watching lists) and, once, that it is watched.
// Each checks first that its bearer is the account this tab was loaded for
// (lib/tabAccount.ts), so a tab that took up another account's sign-in
// writes nothing under it. Pure: tabAccount.test.ts runs it under
// node --test, with a fake fetch.

import type { TrackPicks } from './trackPicks.ts';

export interface PlayerWriter {
  /** Whether a write with this bearer may go (auth/tabAccount.ts tabMayWrite). */
  mayWrite(bearer: string): boolean;
  /** The browser's fetch, in the app. */
  send(url: string, init: RequestInit): Promise<unknown>;
}

function go(w: PlayerWriter, url: string, init: RequestInit, heard?: (answer: unknown) => void): void {
  try {
    void w.send(url, init).then(heard, () => heard?.(null)).catch(() => undefined);
  } catch {
    heard?.(null);
    /* a write that can't leave is dropped, as a failed one is */
  }
}

/** Whether a save was answered that its session's title was moved away. */
async function saysMoved(answer: unknown): Promise<boolean> {
  const r = answer as Partial<Response> | null | undefined;
  if (r?.status !== 410 || !r.json) return false;
  try {
    return ((await r.json()) as { moved?: unknown } | null)?.moved === true;
  } catch {
    return false;
  }
}

export interface SaveOptions {
  /** The play session the place is of, where there is one. */
  session?: string | null;
  /** The audio and the subtitles picked for the title (11.C56); what is left
   *  out, the server keeps as it is. */
  tracks?: TrackPicks;
  /** Once, when the save is answered or failed. `moved`: the title was moved
   *  to another device, and the place not kept. */
  heard?: (moved: boolean) => void;
}

/** POST /api/v1/items/{id}/progress with the playhead and the duration, in
 *  seconds. Whether it went. */
export function saveProgress(
  w: PlayerWriter,
  bearer: string,
  itemId: string,
  positionSec: number,
  durationSec: number,
  { session, tracks, heard }: SaveOptions = {},
): boolean {
  if (!w.mayWrite(bearer)) return false;
  go(
    w,
    `/api/v1/items/${itemId}/progress`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({
        position_sec: positionSec,
        duration_sec: durationSec,
        ...(session ? { session } : {}),
        ...(tracks && (tracks.audio || tracks.subtitle) ? { tracks } : {}),
      }),
      keepalive: true,
    },
    heard && ((answer) => void saysMoved(answer).then(heard)),
  );
  return true;
}

/** POST /api/v1/me/items/{id}/watched. Whether it went. */
export function markWatched(w: PlayerWriter, bearer: string, itemId: string): boolean {
  if (!w.mayWrite(bearer)) return false;
  go(w, `/api/v1/me/items/${encodeURIComponent(itemId)}/watched`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearer}` },
  });
  return true;
}
