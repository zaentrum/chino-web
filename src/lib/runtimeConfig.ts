// Runtime OIDC / API configuration.
//
// A self-hosted deployment (and the demo) must NOT bake the OIDC issuer
// at build time — the same published image points at whatever Keycloak
// its server declares. chino-api exposes that at `GET /api/config`, so
// the SPA fetches it on bootstrap (see main.tsx) and configures
// react-oidc-context from the discovered values.
//
// `/api/config` is an ABSOLUTE path served by chino-api at `/api`; it is
// NOT under the app's base path, so it must never be base-prefixed.

import { HttpError } from './loadFailure.ts';

export interface RuntimeConfig {
  /** Absolute base URL of chino-api, e.g. "https://host/api". */
  apiBase: string;
  /** Whether the server has OIDC configured. */
  oidcEnabled: boolean;
  /** OIDC issuer (Keycloak realm URL) → used as the OIDC `authority`. */
  oidcIssuer: string;
  /** Expected token audience. */
  oidcAudience: string;
  /** Per-client OIDC client ids; the web SPA uses `web`. */
  oidcClientId: {
    web: string;
    [k: string]: string;
  };
  /** What this server can do beyond playback. */
  features: {
    /** The server can file bug reports: its issue tracker is connected. */
    feedback: boolean;
    /** The server keeps an account's Separate movies and shows and answers
     *  a list by kind (docs/chino, watchlist 8.8.1, settings 16.4.7). */
    watchlistKinds: boolean;
    /** The server keeps the rows of home an account switched off
     *  (`home_rows_hidden`, docs/chino, settings 16.C28). */
    homeRows: boolean;
    /** The platform serves what the server's addons add to the apps, at
     *  portal-api's /api/portal/contributions/chino (docs/chino, addons in
     *  the apps 19.4.1): without it the app asks nothing of them. */
    extensions: boolean;
    /** The server orders movies and shows by how often they were watched
     *  and says each title's number (docs/chino, movies and shows 5.C23). */
    mostWatched: boolean;
    /** The server ranks the watch history's most watched
     *  (`/me/viewings/most-watched`, docs/chino, settings 16.C32). */
    historyMostWatched: boolean;
    /** The server keeps the five playback settings with the account
     *  (docs/chino, settings 16.4.9; 16.C33). */
    playbackSettings: boolean;
    /** The server tells a person's devices of each other: what plays on one
     *  shows on the others and is controlled from there (spec/portal/
     *  people.md, A person's own devices). */
    devices: boolean;
    /** And moves a title from one of them to another (the same, Moving). */
    deviceMoves: boolean;
    /** The server takes a person's word that a title is the wrong one
     *  (docs/chino, title actions 6.5.5; 6.C31). */
    wrongTitle: boolean;
  };
}

/**
 * The features a server declares in `/api/config`. Only an explicit `true`
 * switches one on: a server that predates a flag, or sends anything else,
 * gets the feature hidden rather than offered and then failing.
 */
export function featuresFrom(raw: unknown): RuntimeConfig['features'] {
  const features = (raw as { features?: { feedback?: unknown; watchlist_kinds?: unknown; home_rows?: unknown; extensions?: unknown; most_watched?: unknown; history_most_watched?: unknown; playback_settings?: unknown; devices?: unknown; device_moves?: unknown; wrongTitle?: unknown } } | null)
    ?.features;
  return {
    feedback: features?.feedback === true,
    watchlistKinds: features?.watchlist_kinds === true,
    homeRows: features?.home_rows === true,
    extensions: features?.extensions === true,
    mostWatched: features?.most_watched === true,
    historyMostWatched: features?.history_most_watched === true,
    playbackSettings: features?.playback_settings === true,
    devices: features?.devices === true,
    deviceMoves: features?.devices === true && features?.device_moves === true,
    // The server writes this one so (chino-api, /api/config).
    wrongTitle: features?.wrongTitle === true,
  };
}

// Module-level holder so non-React code (lib/feedback.ts) can read the
// resolved authority / client id after bootstrap without a hook.
let RUNTIME: RuntimeConfig | null = null;

/** The resolved runtime config, or null before `loadRuntimeConfig()` runs. */
export function getRuntimeConfig(): RuntimeConfig | null {
  return RUNTIME;
}

/** Whether this server files bug reports, so the app may offer "Report a bug". */
export function feedbackAvailable(): boolean {
  return RUNTIME?.features.feedback === true;
}

/** Whether this server keeps Separate movies and shows and fills a list by
 *  kind, so settings may offer it and the watchlist follow it. */
export function watchlistKindsOffered(): boolean {
  return RUNTIME?.features.watchlistKinds === true;
}

/** Whether this server keeps the rows of home an account switched off, so
 *  settings may offer the group home and home follow it. */
export function homeRowsOffered(): boolean {
  return RUNTIME?.features.homeRows === true;
}

/** Whether this server serves what its addons add to the apps, so the app
 *  may ask for it (lib/contributions.ts). */
export function extensionsOffered(): boolean {
  return RUNTIME?.features.extensions === true;
}

/** Whether this server has the sorts most watched by me and most watched
 *  here (lib/mostWatched.ts). */
export function mostWatchedOffered(): boolean {
  return RUNTIME?.features.mostWatched === true;
}

/** Whether this server ranks the watch history, so its page may offer most
 *  watched (lib/historyMostWatched.ts). */
export function historyMostWatchedOffered(): boolean {
  return RUNTIME?.features.historyMostWatched === true;
}

/** Whether this server keeps the five playback settings with the account
 *  (lib/accountSettings.ts); else they are this device's. */
export function playbackSettingsOffered(): boolean {
  return RUNTIME?.features.playbackSettings === true;
}

/** Whether this server tells a person's devices of each other: without it the
 *  app keeps no connection and its beat says what it always said. */
export function devicesOffered(): boolean {
  return RUNTIME?.features.devices === true;
}

/** Whether a title can be started on another device and moved there: without
 *  it the app offers and does none of it. */
export function deviceMovesOffered(): boolean {
  return RUNTIME?.features.deviceMoves === true;
}

/** Whether this server takes a person's word that a title is the wrong one:
 *  without it a title's page has no menu (lib/wrongTitle.ts). */
export function wrongTitleOffered(): boolean {
  return RUNTIME?.features.wrongTitle === true;
}

/** Reads `playback_settings` anew: the server may be another by now, updated
 *  or rolled back. No answer leaves it as it was. */
export async function refreshPlaybackSettingsFlag(): Promise<void> {
  try {
    const res = await fetch('/api/config', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout?.(10_000) });
    if (!res.ok) return;
    const offered = featuresFrom(await res.json()).playbackSettings;
    if (RUNTIME) RUNTIME.features.playbackSettings = offered;
  } catch {
    /* not reached, or not JSON */
  }
}

/**
 * Fetch `/api/config` and resolve the effective runtime configuration.
 *
 * Precedence for the OIDC authority:
 *   1. Runtime `/api/config` — used when `oidcEnabled` is true AND an
 *      `oidcIssuer` is present. This wins for a real deployment.
 *   2. Build-time `VITE_OIDC_AUTHORITY` — fallback so a pure-static
 *      build (no /api/config) still works.
 *
 * Throws a clear error if the endpoint is unreachable (the network's), returns
 * non-2xx (an HttpError with its status), or serves HTML (an SPA index.html
 * fallback) instead of JSON (a SyntaxError: an answer that couldn't be read),
 * so the start-up screen says why by its case (lib/loadFailure.ts).
 */
export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  const res = await fetch('/api/config', {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new HttpError(res.status, '/api/config');
  }
  // Guard against an SPA fallback (index.html) being served for
  // /api/config — that would parse as JSON-failure or, worse, silently
  // succeed on a lenient server. Require an explicit JSON content type.
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new SyntaxError(
      `/api/config returned non-JSON content-type "${contentType || 'unknown'}" ` +
        '(likely an SPA HTML fallback — the server is not exposing the config endpoint).',
    );
  }

  const raw = (await res.json()) as Partial<RuntimeConfig>;

  const buildFallbackAuthority = import.meta.env.VITE_OIDC_AUTHORITY ?? '';
  const runtimeIssuer =
    raw.oidcEnabled && raw.oidcIssuer ? raw.oidcIssuer : '';
  const oidcIssuer = runtimeIssuer || buildFallbackAuthority;

  const cfg: RuntimeConfig = {
    apiBase: raw.apiBase ?? '',
    oidcEnabled: raw.oidcEnabled ?? false,
    oidcIssuer,
    oidcAudience: raw.oidcAudience ?? '',
    oidcClientId: {
      web: raw.oidcClientId?.web ?? 'chino',
      ...(raw.oidcClientId ?? {}),
    },
    features: featuresFrom(raw),
  };

  RUNTIME = cfg;
  return cfg;
}
