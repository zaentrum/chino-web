// A renewal of the sign-in ends three ways: renewed, refused by the sign-in
// service, or not answered (no answer in time, the network, a 408, a 429, a
// 5xx, a page in the answer's place, a 401 that says nothing of the refresh
// token). Only a refusal says the sign-in no longer holds. Pure:
// renewal.test.ts runs it under node --test; auth/renewingUserManager.ts
// applies it to the app's renewals.

/** Whether a renewal's error says the refresh token no longer holds: the
 *  OAuth error `invalid_grant` (RFC 6749, 5.2), as oidc-client-ts reports it,
 *  an ErrorResponse that carries the code. It carries no status. */
export function signInEnded(error: unknown): boolean {
  const e = error as { name?: unknown; error?: unknown } | null;
  return e?.name === 'ErrorResponse' && e.error === 'invalid_grant';
}

export const UNANSWERED = 'RenewalUnanswered';

/** A renewal that was not answered: the sign-in stays, and the renewal is
 *  tried again. Its message is the failure's own. */
export class RenewalUnanswered extends Error {
  constructor(failure: unknown) {
    super(failure instanceof Error ? failure.message : String(failure));
    this.name = UNANSWERED;
  }
}

/** How long a renewal is waited for before it counts as not answered. */
export const RENEWAL_LIMIT_MS = 30_000;

/** How long a renewal's request stays the one under way: who asks meanwhile
 *  gets it, and no second one carries the same refresh token. Then a new one
 *  may go - a request that never ends would block them all for ever. 3 min is
 *  past the minute or so a gateway usually keeps a request open, and short of
 *  the 5 an access token usually lasts. */
export const GIVE_UP_MS = 3 * 60_000;

/** After a refusal, when the store is looked at once more for another tab's
 *  newer tokens: the service answers the second use of a refresh token at
 *  once, maybe before the first use's answer has arrived. */
export const SECOND_LOOK_MS = 2_000;

/** The pause before a renewal nobody answered is tried again, doubled after
 *  each try that gets none either, up to the longest. */
export const FIRST_PAUSE_MS = 5_000;
export const LONGEST_PAUSE_MS = 60_000;

/** The next tries of a renewal that waits for an answer. */
export class Retries {
  private readonly again: () => void;
  /** The last pause; 0 while nothing waits for an answer, or anew. */
  private pause = 0;
  private waits = false;
  /** Set while a try is set up. */
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `again` renews the sign-in, and says here how it went. */
  constructor(again: () => void) {
    this.again = again;
  }

  /** Whether the last renewal got no answer, and another is to come. */
  get waiting(): boolean {
    return this.waits;
  }

  /** A renewal got no answer: a try is set up, unless one is already - what
   *  else is asked meanwhile doesn't lengthen the pause. */
  noAnswer(): void {
    this.waits = true;
    if (this.timer !== undefined) return;
    this.pause = this.pause ? Math.min(this.pause * 2, LONGEST_PAUSE_MS) : FIRST_PAUSE_MS;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.again();
    }, this.pause);
  }

  /** The sign-in service answered, either way, or there is nothing left to
   *  renew. */
  answered(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pause = 0;
    this.waits = false;
  }

  /** The network is back: what waits is tried at once, its pauses anew. */
  networkBack(): void {
    if (!this.waits) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pause = 0;
    this.again();
  }
}
