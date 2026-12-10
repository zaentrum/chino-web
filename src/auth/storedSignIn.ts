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
    const cfg = getRuntimeConfig();
    if (!cfg) return null;
    const raw = window.localStorage.getItem(`oidc.user:${cfg.oidcIssuer}:${cfg.oidcClientId.web}`);
    if (!raw) return null;
    const token = JSON.parse(raw)?.access_token;
    return typeof token === 'string' && token ? token : null;
  } catch {
    return null;
  }
}
