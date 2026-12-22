// What the gate (auth/AuthGate.tsx) shows in place of the app, or the app.
// Pure: authGate.test.ts runs it under node --test.

import { UNANSWERED } from './renewal.ts';

/** The splash ("Signing you in…"), the start screen that says the account
 *  is deleted (docs/chino, settings 16.5.6), the sign-in that failed, or
 *  the app's screens. */
export type GateScreen = 'splash' | 'account-deleted' | 'sign-in-failed' | 'app';

/**
 * Whether the sign-in failed: an error of react-oidc-context's, but for a
 * renewal nobody answered (lib/renewal.ts) while the person is signed in, or
 * on the way to another page - their sign-in still holds, and it is tried
 * again. The context keeps such an error until a renewal is answered.
 */
export function signInFailed(s: { error?: { name?: string } | null; isLoading: boolean; isAuthenticated: boolean }): boolean {
  if (!s.error) return false;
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
}): GateScreen {
  // Loading anew for another account: none of the old screens is shown, so
  // none of them is clicked, re-rendered with that account's token, or
  // writes under it, until the page goes.
  if (s.leaving) return 'splash';
  if (!s.isLoading && !s.isAuthenticated && s.accountDeleted) return 'account-deleted';
  if (s.error) return 'sign-in-failed';
  if (s.isLoading || !s.isAuthenticated) return 'splash';
  return 'app';
}
