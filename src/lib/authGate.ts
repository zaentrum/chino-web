// What the gate (auth/AuthGate.tsx) shows in place of the app, or the app.
// Pure: authGate.test.ts runs it under node --test.

import { UNANSWERED } from './renewal.ts';

/** The splash ("Signing you in…"), the start screen that says the account
 *  is deleted (docs/chino, settings 16.5.6), the sign-in that failed, the
 *  start that can't reach the server, or the app's screens. */
export type GateScreen = 'splash' | 'account-deleted' | 'sign-in-failed' | 'unreachable' | 'app';

/** The renewal of a sign-in that had run out as the app started
 *  (auth/startRenewal.ts): under way, not answered and tried again, or
 *  refused, which goes to the sign-in page. */
export type StartRenewal = 'renewing' | 'unreachable' | 'refused';

/**
 * Whether the sign-in failed: an error of react-oidc-context's, but for a
 * renewal nobody answered (lib/renewal.ts) while the person is signed in, or
 * on the way to another page - their sign-in still holds, and it is tried
 * again. The context keeps such an error until a renewal is answered. Nor is
 * the refusal of the renewal at the start: it goes to the sign-in page.
 */
export function signInFailed(
  s: { error?: { name?: string; source?: string } | null; isLoading: boolean; isAuthenticated: boolean },
  start: StartRenewal | null = null,
): boolean {
  if (!s.error) return false;
  if (start && s.error.source === 'renewSilent') return false;
  if (s.error.name !== UNANSWERED) return true;
  return !s.isAuthenticated && !s.isLoading;
}

export function gateScreen(s: {
  /** The tab loads anew for another account (lib/tabAccount.ts). */
  leaving: boolean;
  isLoading: boolean;
  isAuthenticated: boolean;
  /** The sign-in failed (signInFailed). */
  error: boolean;
  /** The tab's mark that its account is deleted (auth/accountDeleted.ts). */
  accountDeleted: boolean;
  start: StartRenewal | null;
}): GateScreen {
  // Loading anew for another account: none of the old screens is shown, so
  // none of them is clicked, re-rendered with that account's token, or
  // writes under it, until the page goes.
  if (s.leaving) return 'splash';
  if (!s.isLoading && !s.isAuthenticated && s.accountDeleted) return 'account-deleted';
  if (s.error) return 'sign-in-failed';
  if (s.start === 'unreachable' && !s.isLoading) return 'unreachable';
  if (s.isLoading || !s.isAuthenticated) return 'splash';
  return 'app';
}
