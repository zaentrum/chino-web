import { useEffect, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { accessTokenOf, storedAccessToken, storedSignInKey } from '../auth/storedSignIn';
import type { Device } from '../lib/devices';
import { heldDevices } from '../lib/deviceHeld';
import { devicesOffered } from '../lib/runtimeConfig';
import { subjectOf } from '../lib/streamTokenCache';
import { useDeviceState } from './useDevices';

// The person's other devices as the bar draws them: what the connection says
// (useDevices), and until it has said anything on this page, what the page
// before knew (lib/deviceHeld.ts). Nothing once another tab of the browser is
// signed in as somebody else.

export function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export interface BarDevices {
  account: string | null;
  devices: Device[];
  /** This browser's own ref, as the last `hello` named it. */
  ref: string | null;
  /** No devices are this page's to show: nobody is signed in, the server has
   *  none, or another account is signed in in another tab. Not the same as a
   *  server that can't be reached. */
  gone: boolean;
}

const NONE: Device[] = [];

export function useBarDevices(): BarDevices {
  const auth = useAuth();
  const account = subjectOf(auth.user?.access_token);
  const live = useDeviceState();
  const [held, setHeld] = useState(() => {
    const known = heldDevices(sessionStore(), account, Date.now());
    return known && { ...known, account };
  });
  // The connection has spoken on this page: from then on only it counts.
  const [heard, setHeard] = useState(false);
  if (live.ref !== null && !heard) setHeard(true);
  useEffect(() => {
    if (!held) return;
    const runOut = window.setTimeout(() => setHeld(null), Math.max(0, held.until - Date.now()));
    return () => window.clearTimeout(runOut);
  }, [held]);

  const other = () => {
    const browser = subjectOf(storedAccessToken());
    return browser !== null && browser !== account;
  };
  const [elsewhere, setElsewhere] = useState(other);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== storedSignInKey()) return;
      const token = e.key === null ? storedAccessToken() : accessTokenOf(e.newValue);
      setElsewhere(subjectOf(token) !== account);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [account]);

  if (!devicesOffered() || !account || elsewhere) return { account, devices: NONE, ref: null, gone: true };
  if (live.ref !== null || heard) return { account, devices: live.devices, ref: live.ref, gone: false };
  return { account, devices: held?.account === account ? held.devices : NONE, ref: held?.ref ?? null, gone: false };
}
