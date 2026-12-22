// What the app does when the server answers 401 (docs/chino, playback: "A
// sign-in that expired renews itself; only a refused one leads to sign-in";
// the design system's empty states, specs: signed out). It renews the
// sign-in silently once and asks again; when the renewal is refused, or the
// server still says 401 to the renewed sign-in, it takes the viewer to
// sign-in, and back; when the server still says 401 right after that
// sign-in, it stops and says so - it never goes round again by itself. A
// renewal that can't reach the sign-in service is the connection case.
//
// Each step is remembered for the tab (sessionStorage), not by the screen
// that asked: a screen that couldn't load unmounts while it loads again, and
// the sign-in reloads the page. Pure but for the storage: signInAgain.test.ts
// runs it under node --test.

import { UNANSWERED } from './renewal.ts';

/** How long a renewal or a sign-in counts as just made. */
export const JUST_SIGNED_IN_MS = 60_000;

/** When the last silent renewal and the last sign-in were made, ms. */
export interface SignInMarks {
  renewedAt: number | null;
  signedInAt: number | null;
}

/** What to do about a 401: renew silently, go to sign-in, or stop - the
 *  server refuses even a sign-in just made; or nothing - the server said
 *  the account is deleted. */
export type SignInStep = 'renew' | 'sign-in' | 'refused' | 'deleted';

function recent(at: number | null, now: number): boolean {
  return at !== null && now >= at && now - at < JUST_SIGNED_IN_MS;
}

/** The next step for a 401 answered at `now`. `accountDeleted`: the server
 *  said the account is deleted (lib/deletedAccountWatch.ts), so it is never
 *  renewed or signed in again by itself; it is signed out, and the start
 *  screen says so. */
export function nextSignInStep(marks: SignInMarks, now: number, accountDeleted = false): SignInStep {
  if (accountDeleted) return 'deleted';
  if (recent(marks.signedInAt, now)) return 'refused';
  if (recent(marks.renewedAt, now)) return 'sign-in';
  return 'renew';
}

/**
 * What a screen does about its 401 at `now` (components/CouldntLoad.tsx
 * useSignInAgain), by nextSignInStep over what `read` gives: for an account
 * the server said is deleted, nothing - it is signed out, and the start
 * screen says so (AuthGate); else it says the sign-in was refused, goes to
 * sign-in, or renews. The step taken.
 */
export function onSignedOut(
  now: number,
  read: { marks(): SignInMarks; accountDeleted(): boolean },
  does: { refused(): void; toSignIn(): void; renew(): void },
): SignInStep {
  const step = nextSignInStep(read.marks(), now, read.accountDeleted());
  if (step === 'deleted') return step;
  if (step === 'refused') does.refused();
  else if (step === 'sign-in') does.toSignIn();
  else does.renew();
  return step;
}

/**
 * Why a silent renewal failed: no answer from the sign-in service
 * (lib/renewal.ts: of a renewal with a refresh token, everything but
 * `invalid_grant`; else the network or a timeout) is the connection case;
 * anything else - the service said no, there is no sign-in to renew - is a
 * refused one, which goes to sign-in.
 */
export function renewalFailure(error: unknown): 'unreachable' | 'refused' {
  if (error instanceof TypeError) return 'unreachable';
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'ErrorTimeout' || name === UNANSWERED ? 'unreachable' : 'refused';
}

/**
 * What the sign-in screen says when a sign-in failed, by its error's kind
 * (oidc-client-ts names them; never by its message, which goes under
 * details): the sign-in service out of reach (the network, a timeout), the
 * service saying no (an error answer), or a sign-in that didn't come back
 * whole (its state lost, say). No guess at the viewer's connection, no
 * "please".
 */
export function signInFailureReason(error: unknown): string {
  const e = error as { name?: unknown; innerError?: unknown } | null;
  const name = typeof e?.name === 'string' ? e.name : '';
  if (error instanceof TypeError || name === 'TypeError' || name === 'ErrorTimeout' || name === UNANSWERED || e?.innerError instanceof TypeError) {
    return "Can't reach the sign-in service.";
  }
  if (name === 'ErrorResponse') return "The sign-in service didn't accept the request.";
  return "The sign-in didn't finish.";
}

const KEY = 'chino.signInAgain';
let memory: SignInMarks = { renewedAt: null, signedInAt: null };

function session(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function asTime(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** The marks this tab holds. */
export function readSignInMarks(): SignInMarks {
  try {
    const raw = session()?.getItem(KEY);
    if (raw) {
      const j = JSON.parse(raw) as Partial<SignInMarks>;
      return { renewedAt: asTime(j.renewedAt), signedInAt: asTime(j.signedInAt) };
    }
  } catch {
    // Blocked or unreadable storage: what this page remembers.
  }
  return { ...memory };
}

function write(marks: SignInMarks) {
  memory = { ...marks };
  try {
    session()?.setItem(KEY, JSON.stringify(marks));
  } catch {
    // The page's memory is enough to stop: the sign-in is marked on its
    // return, in the page that asks again.
  }
}

/** A silent renewal succeeded at `now`. */
export function markRenewed(now: number) {
  write({ ...readSignInMarks(), renewedAt: now });
}

/** A sign-in came back at `now` (the sign-in's callback). */
export function markSignedIn(now: number) {
  write({ ...readSignInMarks(), signedInAt: now });
}
