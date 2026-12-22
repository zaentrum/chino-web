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
    const refused = manager.events.addSilentRenewError((error) => setCame(renewalFailure(error)));
    // Any try answered with an access token that has run out too: nothing to
    // open the app with, and asked again it would go round.
    const loaded = manager.events.addUserLoaded((user) => {
      if (user.expired && user.profile.sub === ranOut.profile.sub) setCame('refused');
    });
    manager.startedWith = ranOut;
    // Another tab signed out, or stored its own sign-in. A page back from the
    // browser's back/forward cache heard nothing of it. A stored sign-in that
    // can't be read changes nothing, and its error would quote it.
    const look = () => void manager.takeStored(ranOut).catch(() => undefined);
    window.addEventListener('storage', look);
    window.addEventListener('pageshow', look);
    return () => {
      refused();
      loaded();
      manager.startedWith = null;
      window.removeEventListener('storage', look);
      window.removeEventListener('pageshow', look);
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
