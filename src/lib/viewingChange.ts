// A viewing in Watch history can be moved to another day or deleted (docs/chino,
// settings 16.C31, words 16.9): what is sent and how chino-api's answer is read.
// Pure: viewingChange.test.ts runs it under node --test.

/** The words of a row's actions, their question and their failures (16.9, "A viewing in the history"). */
export const VIEWING_WORDS = {
  changeDay: 'change day',
  delete: 'delete',
  question: 'Delete this viewing?',
  hint: 'It is taken off your watch history.',
  cancel: 'cancel',
  changeFailed: "Couldn't change the day.",
  deleteFailed: "Couldn't delete the viewing.",
} as const;

type Send = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

/** What a change or a delete came to: done, the server refused a later day
 *  (shown under the day), the viewing is no longer there (the history is
 *  loaded again), or it failed (the row stays, with its failure line). */
export type ViewingOutcome = 'done' | 'future' | 'gone' | 'failed';

export function viewingPath(viewingId: number): string {
  return `/api/v1/me/viewings/${encodeURIComponent(String(viewingId))}`;
}

async function outcomeOf(res: { status: number; json: () => Promise<unknown> }): Promise<ViewingOutcome> {
  if (res.status === 204 || (res.status >= 200 && res.status < 300)) return 'done';
  if (res.status === 404) return 'gone';
  if (res.status === 400) {
    try {
      const body = (await res.json()) as { error?: string } | null;
      return body?.error === 'watched_on_in_future' ? 'future' : 'failed';
    } catch {
      return 'failed';
    }
  }
  return 'failed';
}

/** Moves a viewing to `day` ("YYYY-MM-DD"), in the viewer's zone. */
export async function changeViewingDay(send: Send, token: string, viewingId: number, day: string, zone: string): Promise<ViewingOutcome> {
  try {
    return await outcomeOf(
      await send(`${viewingPath(viewingId)}?tz=${encodeURIComponent(zone)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ watched_on: day }),
      }),
    );
  } catch {
    return 'failed';
  }
}

/** Deletes a viewing. */
export async function deleteViewing(send: Send, token: string, viewingId: number): Promise<ViewingOutcome> {
  try {
    return await outcomeOf(await send(viewingPath(viewingId), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }));
  } catch {
    return 'failed';
  }
}

/** The row's failure line, or null when nothing failed. A viewing that is gone isn't a failure. */
export function failureLine(action: 'change' | 'delete', outcome: ViewingOutcome): string | null {
  if (outcome !== 'failed') return null;
  return action === 'change' ? VIEWING_WORDS.changeFailed : VIEWING_WORDS.deleteFailed;
}

/** The row's state across an action: busy while it is sent; a failure keeps
 *  the row as it was and says why; done or gone reloads the history. */
export interface RowState {
  busy: boolean;
  failure: string | null;
}

export const ROW_IDLE: RowState = { busy: false, failure: null };

export function rowAfter(action: 'change' | 'delete', outcome: ViewingOutcome): { row: RowState; reload: boolean } {
  return { row: { busy: false, failure: failureLine(action, outcome) }, reload: outcome === 'done' || outcome === 'gone' };
}

/** A row shows its actions only where chino-api gave its viewing an id. */
export function actionsShown(viewingId: number | undefined): viewingId is number {
  return viewingId !== undefined;
}
