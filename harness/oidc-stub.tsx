// Stands in for react-oidc-context, so the templates render without a sign-in
// service: one account, signed in, whose token names the subject "harness",
// and kept as the browser's sign-in for all its tabs, as oidc-client-ts keeps
// it (src/auth/storedSignIn.ts). The hooks still run their real reads with it.
import type { ReactNode } from 'react';

const payload = btoa(JSON.stringify({ sub: 'harness' })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const user = { access_token: `harness.${payload}.unsigned`, profile: { sub: 'harness' } };

export function useAuth() {
  return {
    isAuthenticated: true,
    isLoading: false,
    user,
    signinRedirect: async () => {},
    signinSilent: async () => user,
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
