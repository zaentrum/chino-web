import { CANT_SIGN_IN } from '../lib/plainHttp';

/**
 * The whole app on a page where no sign-in may start: plain http at a host
 * that is no home address (lib/plainHttp.ts signInRefused; docs/platform,
 * home, the web apps). A page of its own, as the start-up's failure: its
 * title, the one line under it, and no button - nothing here would help.
 */
export function CantSignIn() {
  return (
    <main className="min-h-dvh bg-chino-bg text-chino-fg flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center flex flex-col items-center gap-3">
        <h1 className="font-mono text-2xl md:text-3xl font-semibold">{CANT_SIGN_IN.title}</h1>
        <p className="text-chino-muted leading-relaxed">{CANT_SIGN_IN.reason}</p>
      </div>
    </main>
  );
}
