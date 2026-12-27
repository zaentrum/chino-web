import { useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { ArrowLeft, LogOut, Trash2 } from 'lucide-react';
import { Avatar } from './Avatar';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { forgetTabAccountData } from '../auth/tabAccount';
import { forgetWatchlistChoice } from '../hooks/useWatchlistByKind';
import { forgetHomeRowsChoice } from '../hooks/useHomeRows';
import { forgetPlaybackSettings } from '../hooks/usePlaybackSettings';
import { forgetContributions } from '../hooks/useContributions';
import { toApp } from '../lib/basepath';
import { SCREEN_BAR } from '../lib/phoneFrame';

/**
 * The account page at /me (docs/chino, words: "account", not "profile"). Shows the signed-in user's name + email (from
 * the OIDC userinfo claims), Sign out and Delete Account (the account
 * and what this server keeps of it, asked first: DeleteAccountDialog).
 * The watch history is on a page of its own, opened from the avatar's menu
 * (WatchHistoryPage.tsx, 16.C29).
 */
export function ProfilePage() {
  const auth = useAuth();

  const profile = auth.user?.profile;
  const name = (profile?.name as string | undefined)
    || (profile?.preferred_username as string | undefined)
    || (profile?.email as string | undefined)
    || 'Account';
  const email = profile?.email as string | undefined;

  // What the tab keeps of the account goes with it: its stream token and
  // its hero pool (auth/tabAccount.ts); and the browser's copy of its
  // Separate movies and shows (hooks/useWatchlistByKind.ts), and of the list
  // of what the server's addons add (hooks/useContributions.ts).
  const signOut = () => {
    forgetWatchlistChoice(auth.user?.access_token);
    forgetHomeRowsChoice(auth.user?.access_token);
    forgetPlaybackSettings(auth.user?.access_token);
    forgetContributions(auth.user?.access_token);
    forgetTabAccountData();
    void auth.signoutRedirect();
  };
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="min-h-screen bg-chino-bg text-white">
      {/* 2rem under the status bar's inset (--chino-safe-top). */}
      <div className="max-w-6xl mx-auto px-6 pt-[calc(2rem+var(--chino-safe-top))] pb-8">
        <div className="flex items-center gap-3 mb-8">
          <button
            onClick={() => { if (window.history.length > 1) window.history.back(); else window.location.assign(toApp('/')); }}
            className="p-2 bg-black/50 hover:bg-black/70 transition-colors"
            title={SCREEN_BAR.back}
            aria-label={SCREEN_BAR.back}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-3xl font-bold">Account</h1>
        </div>

        {/* Identity card. Keycloak gives us name / email / preferred_username;
            we render whatever's available so the page is meaningful even on
            minimal claim sets. */}
        <div className="bg-chino-surface border border-chino-border rounded-lg p-6 mb-10 flex flex-wrap items-center gap-4">
          <Avatar size={64} className="shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-xl font-medium truncate">{name}</div>
            {email && email !== name ? (
              <div className="text-sm text-chino-muted truncate">{email}</div>
            ) : null}
          </div>
          {/* On a phone the buttons take a row of their own, below the name. */}
          <div className="flex gap-2 w-full sm:w-auto">
            <button
              onClick={signOut}
              className="px-4 py-2 bg-white/10 hover:bg-white/20 transition-colors flex items-center gap-2"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
              <span className="text-sm">Sign out</span>
            </button>
            <button
              onClick={() => setDeleteOpen(true)}
              className="px-4 py-2 border border-chino-red/40 text-chino-red hover:bg-chino-red/10 transition-colors flex items-center gap-2"
              aria-haspopup="dialog"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span className="text-sm">Delete Account</span>
            </button>
          </div>
        </div>
        {deleteOpen ? <DeleteAccountDialog onClose={() => setDeleteOpen(false)} /> : null}
      </div>
    </div>
  );
}
