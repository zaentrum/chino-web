// Stands in for react-oidc-context, so the templates render without a sign-in
// service: one account, signed in, whose token names the subject "harness",
// and kept as the browser's sign-in for all its tabs, as oidc-client-ts keeps
// it (src/auth/storedSignIn.ts). The hooks still run their real reads with it.
//
// A silent renewal goes as react-oidc-context's does: its promise resolves
// with the new sign-in, and the provider's user changes a render later (its
// USER_LOADED), so a screen that reads the token at once still holds the one
// that expired. Each renewal's token is a new one of the same account; where
// `harness-action=signed-out-same`, the renewal comes back with the token it
// had, and where `renewal-unreachable`, the first renewal can't reach the
// sign-in service (a TypeError, as fetch's).
import { useSyncExternalStore, type ReactNode } from 'react';

const payload = btoa(JSON.stringify({ sub: 'harness' })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const signIn = (n: number) => ({ access_token: `harness.${payload}.${n ? `renewed-${n}` : 'unsigned'}`, profile: { sub: 'harness' } });

let user = signIn(0);
let renewals = 0;
let unreachable = 0;
const action = (how: string) => document.cookie.split('; ').includes(`harness-action=${how}`);
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function signinSilent() {
  if (action('renewal-unreachable') && !unreachable++) throw new TypeError('Failed to fetch');
  const next = action('signed-out-same') ? user : signIn(++renewals);
  setTimeout(() => {
    if (next === user) return;
    user = next;
    listeners.forEach((listener) => listener());
  }, 0);
  return next;
}

export function useAuth() {
  const now = useSyncExternalStore(subscribe, () => user);
  return {
    isAuthenticated: true,
    isLoading: false,
    user: now,
    signinRedirect: async () => {},
    signinSilent,
    signoutRedirect: async () => {},
  };
}

/** Keeps the account as the browser's sign-in, under oidc-client-ts's key. */
export function keepStoredSignIn(issuer: string, client: string): void {
  localStorage.setItem(`oidc.user:${issuer}:${client}`, JSON.stringify(user));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function hasAuthParams() {
  return false;
}
