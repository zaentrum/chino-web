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
import { ACCOUNT_WORDS, PAGE_HEADING } from '../lib/chromeWords';
import { Button, ncScreen } from './designSystem';

/**
 * The account page at /me (docs/chino, words: "account", not "profile";
 * settings 16.5.1, 16.5.2; 16.C12). Shows the signed-in user's name + email (from
 * the OIDC userinfo claims), sign out and delete account (the account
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
    <div className="min-h-screen bg-chino-bg pb-[var(--chino-device-bar)] text-white" data-nc-screen={ncScreen()}>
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
          <h1 className={`${PAGE_HEADING} !mb-0`}>{ACCOUNT_WORDS.heading}</h1>
        </div>

        {/* Identity card. Keycloak gives us name / email / preferred_username;
            we render whatever's available so the page is meaningful even on
            minimal claim sets. */}
        {/* A card from 640 px on; on a phone who is signed in stands on the
            page, the buttons under it across the width. */}
        <div className="mb-10 flex flex-wrap items-center gap-4 sm:bg-chino-surface sm:border sm:border-chino-border sm:p-6">
          <Avatar size={64} className="shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-xl font-medium truncate">{name}</div>
            {email && email !== name ? (
              <div className="text-sm text-chino-muted truncate">{email}</div>
            ) : null}
          </div>
          <div className="flex flex-col gap-2 w-full sm:w-auto sm:flex-row">
            <Button leading={<LogOut className="w-4 h-4" aria-hidden />} onClick={signOut}>
              {ACCOUNT_WORDS.signOut}
            </Button>
            <Button
              variant="danger"
              leading={<Trash2 className="w-4 h-4" aria-hidden />}
              onClick={() => setDeleteOpen(true)}
              aria-haspopup="dialog"
            >
              {ACCOUNT_WORDS.deleteAccount}
            </Button>
          </div>
        </div>
        {deleteOpen ? <DeleteAccountDialog onClose={() => setDeleteOpen(false)} /> : null}
      </div>
    </div>
  );
}
