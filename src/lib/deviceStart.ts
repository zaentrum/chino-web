// A title that another of the person's devices starts in this browser, and
// the stream it moves here (spec/portal/people.md, A person's own devices,
// Moving; spec/chino/casting.md 14.7.6 and 14.7.7). The ask is lib/startTaker.ts
// to take, the player does the rest (hooks/useStartOrder.ts); this is what
// they share: the order, the take, and what is kept for the way back where
// nothing came of it. Asked data is in memory only, never in the address or
// the storage.
//
// No React and no DOM: deviceStart.test.ts runs it under node --test.

import type { Ask } from './devices.ts';

export interface StartWish {
  itemId: string;
  extraId: string | null;
  /** Where to begin; null: the title's own saved place. */
  positionSec: number | null;
  /** null: this device's own choice. */
  audio: string | null;
  /** null is none; left out, this device's own choice. */
  subtitle?: string | null;
  paused: boolean;
  /** The play session to take over. */
  session: string | null;
  /** Who asked. */
  from: string | null;
  /** This browser's own move, chosen here: nobody asked, a click in the
   *  player ends nothing, and a refused sound begins muted. */
  local?: boolean;
}

export function startWish(ask: Ask): StartWish | null {
  if (!ask.itemId) return null;
  return {
    itemId: ask.itemId,
    extraId: ask.extraId ?? null,
    positionSec: ask.positionSec ?? null,
    audio: ask.audio ?? null,
    ...(ask.subtitle !== undefined ? { subtitle: ask.subtitle } : {}),
    paused: ask.paused === true,
    session: ask.session ?? null,
    from: ask.from,
  };
}

/** The player's address for a title, or for an extra of it. */
export function playerPath(itemId: string, extraId: string | null): string {
  return extraId
    ? `/trailer/${encodeURIComponent(itemId)}/${encodeURIComponent(extraId)}`
    : `/player/${encodeURIComponent(itemId)}`;
}

export type StartReason = 'not_now' | 'cannot_play' | 'needs_click' | 'title_not_found' | 'too_many_streams';

export type StartResult =
  | { done: true; state: 'playing' | 'paused'; positionSec: number }
  | { done: false; reason: StartReason };

/** Loading is given up, and no `take` begins, later than this before the
 *  ask's time is up. */
export const TAKE_ROOM_MS = 4_000;

/** One start under way. It ends once: with the player's word, with a press
 *  here or a stop, or when its time is up. */
export class StartOrder {
  readonly wish: StartWish;
  readonly result: Promise<StartResult>;
  /** A `take` is out: it is finished whatever the clock says. */
  sending = false;
  /** A `take` was sent: the other device may have given the title up, so a
   *  press or a key here no longer ends the start. */
  sent = false;
  /** The order lets the title play from here on: until then it is held. */
  going = false;
  private taken = false;
  private readonly until: number;
  private readonly now: () => number;
  private settle!: (r: StartResult) => void;
  private ended: StartResult | null = null;
  private attached = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(wish: StartWish, until: number, now: () => number = () => Date.now()) {
    this.wish = wish;
    this.until = until;
    this.now = now;
    this.result = new Promise((resolve) => (this.settle = resolve));
    this.wait();
  }

  get over(): StartResult | null {
    return this.ended;
  }

  /** Whether there is time to begin a take, or to go on loading for one. */
  inTime(): boolean {
    return this.until - TAKE_ROOM_MS - this.now() > 0;
  }

  /** The other device has given the title up: the clock is done with. */
  took(): void {
    this.taken = true;
    this.going = true;
  }

  finish(result: StartResult): void {
    if (this.ended) return;
    this.ended = result;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.settle(result);
  }

  fail(reason: StartReason): void {
    this.finish({ done: false, reason });
  }

  /** A player that carries it out; the call it makes as it goes. One that
   *  goes before the end has been left by somebody here. */
  attach(): () => void {
    this.attached++;
    return () => {
      this.attached--;
      // Not for a player mounted anew at once (React's StrictMode).
      setTimeout(() => {
        if (this.attached === 0) this.fail('not_now');
      }, 0);
    };
  }

  private wait(): void {
    const left = this.until - TAKE_ROOM_MS - this.now();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.sending && !this.taken) this.fail('not_now');
    }, Math.max(0, left));
  }
}

let order: StartOrder | null = null;

/** The order a player that mounts next is to carry out. */
export function putOrder(next: StartOrder): void {
  order = next;
}

export function orderFor(itemId: string, extraId: string | null): StartOrder | null {
  return order && !order.over && order.wish.itemId === itemId && order.wish.extraId === extraId ? order : null;
}

// ---- the way back ----------------------------------------------------------

/** A player that was left for a start which came to nothing: how it is to be
 *  found again. `stop`: it was stopped, and leaves as it opens. */
export interface Return {
  itemId: string;
  extraId: string | null;
  positionSec: number;
  paused: boolean;
  stop: boolean;
}

/** The way back is a step of the same document: later than this, the page
 *  was left some other way. */
const RETURN_MS = 5_000;

let kept: (Return & { at: number }) | null = null;

export function keepReturn(back: Return, now = Date.now()): void {
  kept = { ...back, at: now };
}

export function returnOf(itemId: string, extraId: string | null, now = Date.now()): Return | null {
  return kept && kept.itemId === itemId && kept.extraId === extraId && now - kept.at < RETURN_MS ? kept : null;
}

export function forgetReturn(): void {
  kept = null;
}

// ---- take ------------------------------------------------------------------

export const takeUrl = (session: string) => `/api/v1/play/sessions/${encodeURIComponent(session)}/take`;

export type TakeAnswer =
  | { kind: 'taken'; positionSec: number | null; paused: boolean }
  | { kind: 'no_answer' }
  /** A 5xx, or the waiting session ran out: open once more and take again. */
  | { kind: 'again' }
  | { kind: 'refused' };

export function takeAnswerOf(status: number, body: unknown): TakeAnswer {
  const b = (typeof body === 'object' && body !== null ? body : {}) as { positionSec?: unknown; state?: unknown; by?: unknown };
  if (status === 200) {
    return { kind: 'taken', positionSec: typeof b.positionSec === 'number' ? b.positionSec : null, paused: b.state === 'paused' };
  }
  if (status === 410) return { kind: b.by === 'timeout' ? 'again' : 'refused' };
  // 503 is the server saying not now; it was not asked of the other device.
  return { kind: status >= 500 && status !== 503 ? 'again' : 'refused' };
}

export interface TakeDeps {
  /** POST take of `old`, for the session `own`. */
  take(old: string, own: string): Promise<TakeAnswer>;
  /** This player's session, null without one. */
  own(): string | null;
  /** Another opening with the same `from`: the new session, and whether it
   *  still waits to take over. null where none was opened. */
  again(): Promise<{ id: string; waits: boolean } | null>;
  /** Whether a take may still begin. */
  may(): boolean;
}

export type Took =
  | { kind: 'taken'; positionSec: number | null; paused: boolean }
  /** There is nothing to take over any more. */
  | { kind: 'nothing' }
  | { kind: 'failed' };

/** Takes `old` over: the same body once more after no answer, and once more
 *  with a new session after that, a 5xx or a session that ran out; the new
 *  session's take too is sent once more after no answer. */
export async function takeOver(deps: TakeDeps, old: string): Promise<Took> {
  const send = async (own: string): Promise<TakeAnswer> => (deps.may() ? deps.take(old, own) : { kind: 'refused' });
  const own = deps.own();
  if (!own) return { kind: 'failed' };
  let answer = await send(own);
  if (answer.kind === 'no_answer') answer = await send(own);
  if (answer.kind === 'no_answer' || answer.kind === 'again') {
    if (!deps.may()) return { kind: 'failed' };
    const next = await deps.again();
    if (!next) return { kind: 'failed' };
    if (!next.waits) return { kind: 'nothing' };
    answer = await send(next.id);
    if (answer.kind === 'no_answer') answer = await send(next.id);
  }
  return answer.kind === 'taken' ? answer : { kind: 'failed' };
}

/** Where a title goes on: what was said, else where it stands; never past
 *  its end. */
export function goOnAt(said: number | null, stands: number, duration: number): number {
  const at = said ?? stands;
  return duration > 0 ? Math.max(0, Math.min(at, Math.max(0, duration - 1))) : Math.max(0, at);
}
