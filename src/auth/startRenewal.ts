// The app started with a sign-in whose access token has run out: it is
// renewed with the refresh token kept beside it, and only a refused one goes
// to the sign-in page. What the gate shows meanwhile is lib/authGate.ts's.

import { useEffect, useState } from 'react';
import type { AuthContextProps } from 'react-oidc-context';
import type { StartRenewal } from '../lib/authGate';
import { renewalFailure } from '../lib/signInAgain';
import { accountWasDeleted } from './accountDeleted';
import { oidcUserManager } from './oidc';

/** What the renewal at the start has come to, null where there is none to
 *  make: signed in, nobody signed in, or no refresh token. `again` tries it
 *  at once. */
export function useStartRenewal(auth: AuthContextProps): { start: StartRenewal | null; again: () => void } {
  // A deleted account's sign-in is not renewed, nor once its start screen
  // was left for the sign-in page.
  const [deleted] = useState(accountWasDeleted);
  const manager = oidcUserManager();
  // The provider reads whether a sign-in has run out as it loads it.
  const ranOut = manager && !deleted && !auth.isAuthenticated && auth.user?.refresh_token ? auth.user : null;
  const waits = ranOut !== null;
  const [came, setCame] = useState<'unreachable' | 'refused' | null>(null);
  const [tries, setTries] = useState(0);
  if (!waits && came) setCame(null);

  useEffect(() => {
    if (!manager || !ranOut) return;
    let live = true;
    // Renewed, or signed out elsewhere, the provider hears it.
    void manager.renewAtStart(ranOut).catch((error) => {
      if (live) setCame(renewalFailure(error));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waits, tries]);

  useEffect(() => {
    if (!manager || !ranOut) return;
    // A later try, made by itself (auth/renewingUserManager.ts), was refused.
    const heard = manager.events.addSilentRenewError((error) => setCame(renewalFailure(error)));
    // Another tab signed out, or stored its own sign-in.
    const onStorage = () => void manager.takeStored(ranOut);
    window.addEventListener('storage', onStorage);
    return () => {
      heard();
      window.removeEventListener('storage', onStorage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waits]);

  return {
    start: waits ? (came ?? 'renewing') : null,
    again: () => {
      setCame(null);
      setTries((n) => n + 1);
    },
  };
}
