import { getRuntimeConfig } from '../lib/runtimeConfig';

/**
 * The access token of the sign-in the browser keeps for all its tabs, null
 * where it keeps none. oidc-client-ts stores the user in localStorage (the
 * `userStore` of auth/oidc.ts) under `oidc.user:${authority}:${client_id}`:
 * WebStorageStateStore's `oidc.` prefix and its `user:` key. A tab's own
 * sign-in, in memory, can be older: another tab may have signed out, or in
 * as another account, since (auth/tabAccount.ts).
 *
 * Read outside React too (the automatic bug reports), after the app has
 * mounted, which waits for the config that names the authority and the
 * client; before it, null.
 */
export function storedAccessToken(): string | null {
  try {
    const key = storedSignInKey();
    return key === null ? null : accessTokenOf(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

/** The key the sign-in is kept under, null before the config names it. */
export function storedSignInKey(): string | null {
  const cfg = getRuntimeConfig();
  return cfg ? `oidc.user:${cfg.oidcIssuer}:${cfg.oidcClientId.web}` : null;
}

/** The access token in a kept sign-in, as storage says it changed to; null
 *  for none. */
export function accessTokenOf(raw: string | null): string | null {
  try {
    if (!raw) return null;
    const token = JSON.parse(raw)?.access_token;
    return typeof token === 'string' && token ? token : null;
  } catch {
    return null;
  }
}
