import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AuthProvider } from 'react-oidc-context';
import './fonts.css';
import './index.css';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { buildOidcConfig } from './auth/oidc';
import { loadRuntimeConfig, type RuntimeConfig } from './lib/runtimeConfig';
import { installErrorReporting } from './lib/errorReporter';
import { installDeletedAccountWatch } from './auth/accountDeleted';
import { LOADING_NAME } from './lib/playerStatus';
import { CouldntStart } from './components/CouldntStart';
import { CantSignIn } from './components/CantSignIn';
import { provideSha256, signInRefused } from './lib/plainHttp';

// A page on plain http has no crypto.subtle: the SHA-256 the sign-in and a
// bug report's fingerprint need, given before either runs (lib/plainHttp.ts).
provideSha256();

// Global error / unhandled-rejection listeners → auto bug reports.
// Installed before the first render so even a crash during mount is
// caught. Idempotent, so StrictMode / HMR re-evaluation is safe.
installErrorReporting();

// An account the server has deleted is signed out on this tab, whichever
// request heard it (auth/accountDeleted.ts).
installDeletedAccountWatch();

const root: Root = createRoot(document.getElementById('root')!);

// Minimal, dependency-free splash while we fetch /api/config. Kept in
// plain markup (no app components) so it renders even before the OIDC
// context / app tree exist. Palette matches the on-brand dark cards in
// AuthGate. The spinner alone, in a square frame, as every loading screen
// (LoadingState): a screen reader hears "Loading", nothing more is shown.
function BootstrapLoading() {
  return (
    <div role="status" className="min-h-dvh bg-chino-bg text-chino-muted flex flex-col items-center justify-center p-6">
      <div aria-hidden className="w-16 h-16 bg-chino-surface border border-chino-border flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-chino-border border-t-chino-accent animate-spin" />
      </div>
      <span className="sr-only">{LOADING_NAME}</span>
    </div>
  );
}

function renderApp(cfg: RuntimeConfig) {
  root.render(
    <StrictMode>
      <AuthProvider {...buildOidcConfig(cfg)}>
        {/* Boundary sits INSIDE the AuthProvider so a render crash keeps
            the OIDC session alive — the post-reload sign-in is silent. */}
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </AuthProvider>
    </StrictMode>,
  );
}

// Async bootstrap: show a splash, discover runtime config from
// /api/config, then mount the app configured with the discovered OIDC
// authority + client id. On failure render an on-brand error with Retry.
async function bootstrap() {
  // Plain http at a host that is no home address: no sign-in starts, and
  // the page says so in place of the app.
  if (signInRefused(window.location)) {
    root.render(
      <StrictMode>
        <CantSignIn />
      </StrictMode>,
    );
    return;
  }
  root.render(
    <StrictMode>
      <BootstrapLoading />
    </StrictMode>,
  );
  try {
    const cfg = await loadRuntimeConfig();
    renderApp(cfg);
  } catch (err) {
    root.render(
      <StrictMode>
        <CouldntStart error={err} onRetry={() => void bootstrap()} />
      </StrictMode>,
    );
  }
}

void bootstrap();

// Register the PWA service worker — enables "Add to Home Screen" on
// iOS/Android with standalone chrome, caches the app shell + artwork
// for fast cold starts on flaky connections, and is the criterion
// Chrome needs to surface the Install prompt. Failures are
// non-fatal; the app works fine without the SW.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
