import { useCallback, useRef } from 'react';
import { useAuth } from 'react-oidc-context';
import { oidcUserManager } from '../auth/oidc';
import { tabMayWrite } from '../auth/tabAccount';
import type { AskOutcome } from '../lib/deviceBar';
import { sendAsk, type AskDeps } from '../lib/deviceSend';
import { subjectOf } from '../lib/streamTokenCache';

/** An ask sent as this account, by the bar's button and by the full controls:
 *  with the sign-in the tab may write with, renewed once where the server
 *  refuses it. */
export function useSendAsk(account: string | null) {
  const auth = useAuth();
  const bearer = useRef<string | undefined>(undefined);
  bearer.current = auth.isAuthenticated ? auth.user?.access_token : undefined;
  return useCallback(
    (ref: string, ask: Parameters<typeof sendAsk>[2], by: string | null, answered?: AskDeps['answered'], giveUp?: AbortSignal): Promise<AskOutcome> => {
      const may = () => {
        const token = bearer.current;
        return token && tabMayWrite(token) ? token : undefined;
      };
      return sendAsk(
        {
          fetch: (url, init) => fetch(url, init),
          bearer: may,
          renewBearer: async () => {
            const held = may();
            const next = (await oidcUserManager()?.signinSilent())?.access_token;
            return held && next && next !== held && subjectOf(next) === account ? next : undefined;
          },
          answered,
        },
        ref,
        ask,
        by,
        giveUp,
      );
    },
    [account],
  );
}
