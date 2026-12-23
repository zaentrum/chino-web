// Marking as watched asks for a day (docs/chino, settings 16.C30, words 16.9):
// what the question says, what a mark sends and how chino-api's answer is read.
// Pure: markDay.test.ts runs it under node --test.

/** The words of the question (16.9, "Marking a day"). */
export const MARK_DAY_WORDS = {
  question: 'When did you watch it?',
  today: 'Today',
  chooseDay: 'choose a day',
  mark: 'mark as watched',
  again: 'mark again',
  cancel: 'cancel',
  future: "A day can't be later than today.",
} as const;

/** The viewer's IANA time zone, as the browser has it. */
export function viewerZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** The calendar day of a moment in `zone`: "2026-12-17". */
export function dayOf(now: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** The chosen day, "YYYY-MM-DD", or null while none is chosen (or it is not a day). */
export function validDay(typed: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(typed) && !Number.isNaN(Date.parse(`${typed}T00:00:00Z`)) ? typed : null;
}

/** A day the control can't take: later than today in the viewer's zone. */
export function isFuture(day: string, today: string): boolean {
  return day > today;
}

/** What marking sends: Today as it always did (no day, no body), a chosen
 *  day as `watched_on` with the viewer's zone in `tz`. */
export function markRequest(itemId: string, day: string | null, zone: string): { url: string; body?: string; headers: Record<string, string> } {
  const base = `/api/v1/me/items/${encodeURIComponent(itemId)}/watched`;
  if (!day) return { url: base, headers: {} };
  return { url: `${base}?tz=${encodeURIComponent(zone)}`, body: JSON.stringify({ watched_on: day }), headers: { 'Content-Type': 'application/json' } };
}

/** What the answer means for the question: kept, or a later day refused
 *  (shown under the day), or anything else - not a thing the viewer can
 *  fix in the question, so the mark is treated as sent, as before. A show's
 *  mark that didn't go is 'failed' (6.C28): chino-api marks its episodes and
 *  writes nothing where it can't list them (502), so it isn't marked. */
export type MarkOutcome = 'marked' | 'future' | 'failed';

export async function markOutcome(res: { status: number; json: () => Promise<unknown> }): Promise<MarkOutcome> {
  if (res.status !== 400) return 'marked';
  try {
    const body = (await res.json()) as { error?: string } | null;
    return body?.error === 'watched_on_in_future' ? 'future' : 'marked';
  } catch {
    return 'marked';
  }
}

/** Marks an item watched (on `day`, or as it goes today) and says whether
 *  the server refused the day. A network error is swallowed: the caller's
 *  optimism stands, a stale view resolves on the next load - but not for a
 *  `show`, where that or any refusal is 'failed' (6.C28). */
export async function postMark(
  send: (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json: () => Promise<unknown> }>,
  token: string,
  itemId: string,
  day: string | null,
  zone: string,
  show = false,
): Promise<MarkOutcome> {
  const req = markRequest(itemId, day, zone);
  try {
    const res = await send(req.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, ...req.headers },
      ...(req.body !== undefined ? { body: req.body } : {}),
    });
    const outcome = await markOutcome(res);
    return show && outcome === 'marked' && res.status >= 300 ? 'failed' : outcome;
  } catch {
    return show ? 'failed' : 'marked';
  }
}

/** The name of the action beside the watched control of a marked item. */
export const MARK_AGAIN_NAME = MARK_DAY_WORDS.again;

/** Mark again is offered for an item that is already marked, and only then. */
export function markAgainShown(watched: boolean): boolean {
  return watched;
}

/** What a press of the watched control does: a mark asks for a day first, a
 *  marked item's mark comes off in one press, with no question. */
export function watchedPress(watched: boolean): 'ask' | 'unmark' {
  return watched ? 'unmark' : 'ask';
}

/** Whether the item shows as marked once a mark call is answered: a refused
 *  day or a failed mark changes nothing, any other answer leaves the mark on. */
export function markedAfter(wasMarked: boolean, outcome: MarkOutcome): boolean {
  return outcome === 'marked' ? true : wasMarked;
}

/** The question closed by cancel: nothing is sent and the mark is as it was. */
export function askClosed(watched: boolean): { sent: false; watched: boolean } {
  return { sent: false, watched };
}

/** The confirming button of the day question: a first mark says "mark as
 *  watched"; a viewing's change of day (16.C31) names its own words. */
export function confirmLabel(label?: string): string {
  return label ?? MARK_DAY_WORDS.mark;
}
