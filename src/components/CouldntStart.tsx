import { RotateCw } from 'lucide-react';
import { TRY_AGAIN, startupFailure } from '../lib/loadFailure';
import { FailureDetails } from './CouldntLoad';

// The app couldn't start: what the server's /api/config answered says why,
// by its case (lib/loadFailure.ts startupFailure) - "Can't reach the
// server." only when nothing answered - with try again, which runs the
// start-up again and shows the loading screen while it runs, and the status
// under details. A 404 means no chino server answers at the page's own
// address - never an app update to check for, on the web. A page of
// its own: its title the page's heading, not read out as it appears, as
// every couldn't-load screen (CouldntLoad, StatusPage). The gate shows it too,
// where the sign-in kept in the browser couldn't be renewed (AuthGate): with
// `onSignIn`, the way to the sign-in page.
export function CouldntStart({ error, onRetry, onSignIn }: { error: unknown; onRetry: () => void; onSignIn?: () => void }) {
  const { title, reason, status } = startupFailure(error);
  return (
    <main className="min-h-dvh bg-chino-bg text-chino-fg flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center flex flex-col items-center gap-3">
        <h1 className="font-mono text-2xl md:text-3xl font-semibold">{title}</h1>
        <p className="text-chino-muted leading-relaxed">{reason}</p>
        <div className="mt-5 flex flex-wrap gap-2 justify-center">
          <button
            type="button"
            onClick={onRetry}
            className="h-12 px-5 inline-flex items-center gap-2 bg-chino-accent hover:brightness-110 text-chino-bg font-mono font-medium"
          >
            <RotateCw className="w-4 h-4" aria-hidden />
            {TRY_AGAIN}
          </button>
          {onSignIn ? (
            <button
              type="button"
              onClick={onSignIn}
              className="h-12 px-5 bg-chino-surface-2 hover:bg-chino-border-2 text-chino-text font-mono font-medium"
            >
              sign in again
            </button>
          ) : null}
        </div>
        <div className="mt-3">
          <FailureDetails status={status} />
        </div>
      </div>
    </main>
  );
}
