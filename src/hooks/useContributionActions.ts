import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import {
  ACTION_TIMEOUT_MS,
  actionFailed,
  actionId,
  actionRuns,
  focusAfter,
  questionOf,
  resendRenewed,
  sendAction,
  signedOut,
  withinTime,
  type ActionOutcome,
  type ActionRuns,
  type Question,
  type Resend,
} from '../lib/contributionActions';
import type { ContentAction } from '../lib/contributionContent';
import type { Contribution } from '../lib/contributions';
import { acceptLanguage } from '../lib/people';
import { tabMayWrite } from '../auth/tabAccount';
import { readContributionsAgain } from './useContributions';
import { useSignInAgain } from '../components/CouldntLoad';
import { ACTION_TOASTS } from '../components/addons/AddonActions';
import type { Offered, OnAction } from '../components/addons/AddonParts';

// The actions of a page of an addon's (docs/chino, addons in the apps,
// 19.7; lib/contributionActions.ts): an action asks first where the addon
// declares a question, and is sent to portal-api with the tab's bearer -
// only one of the tab's account - while its button rests, for 15 seconds at
// the most. Once the addon took it, its toast shows and the content is read
// again; where it failed, the warning banner stands until an action works or
// the page goes. A sign-in that expired (401) goes the app's own way: renewed
// silently once, else to sign-in (components/CouldntLoad.tsx useSignInAgain);
// once renewed, the action is sent again, once, when the renewed token is the
// page's - the renewal resolves a render before it is - and never with the
// token refused; where none comes within 15 seconds, the addon didn't answer
// (resendRenewed). Its button rests meanwhile, and no other action goes with
// the token refused. What an action comes to after the page went settles
// nothing. A question holds only while the row or page it was asked on still
// offers its action, by key and values: else it closes and nothing is sent.
//
// The focus: a button that rests takes none, so once the action came to
// something - and its content was read again - the focus goes back to the
// button that sent it, or the row's menu, where the person hasn't moved it
// meanwhile; where its row went with the action, to the menu of the row now
// in its place, else of the row before it; else to the page's heading. The
// button is the one the press said (OnAction), never only what has the
// focus: Safari doesn't focus a button on a click.

export interface PageActions {
  /** An action pressed, with the button that sent it. */
  onAction: OnAction;
  /** Whether its button rests. */
  busy: (action: ContentAction) => boolean;
  /** The question that shows, null for none, and the button that asked. */
  asking: Question | null;
  askedFrom: HTMLElement | null;
  confirm: () => void;
  cancel: () => void;
  /** The banner's sentence, where an action failed. */
  failure: { sentence: string; at: number } | null;
}

/** The button that sent an action: itself, and where its row was. */
interface SentFrom {
  el: HTMLElement | null;
  list: Element | null;
  row: number | null;
}

function sentFrom(el: HTMLElement | null): SentFrom {
  const li = el?.closest('li') ?? null;
  const list = li?.parentElement ?? null;
  return { el, list, row: li && list ? Array.prototype.indexOf.call(list.children, li) : null };
}

const ROW_MENU = 'button[aria-haspopup="menu"]';

/** Whether the focus is nowhere a person put it: on the page itself, or on a
 *  button that rests or went. */
function focusLost(): boolean {
  const el = document.activeElement;
  return !el || el === document.body || !el.isConnected || (el instanceof HTMLButtonElement && el.disabled);
}

/** The page's heading that shows: the computer's, or the phone's bar's. */
function pageHeading(): HTMLElement | null {
  for (const h of Array.from(document.querySelectorAll<HTMLElement>('h1'))) {
    if (h.getClientRects().length > 0) return h;
  }
  return null;
}

/** The focus once an action came to something (focusAfter). */
function focusBack(from: SentFrom): void {
  const el = from.el;
  const rows = from.list?.isConnected ? Array.from(from.list.children) : [];
  const where = focusAfter(
    focusLost(),
    el ? { there: el.isConnected, enabled: !(el instanceof HTMLButtonElement && el.disabled), row: from.row } : null,
    rows.map((li) => !!li.querySelector(ROW_MENU)),
  );
  if (where.to === 'sender') el?.focus();
  else if (where.to === 'row') rows[where.index]?.querySelector<HTMLElement>(ROW_MENU)?.focus();
  else if (where.to === 'heading') {
    const h = pageHeading();
    if (h) {
      if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
      h.focus();
    }
  }
}

const WINDOW_TIMERS = {
  setTimeout: (run: () => void, ms: number) => window.setTimeout(run, ms),
  clearTimeout: (timer: unknown) => window.clearTimeout(timer as number),
};

export function useContributionActions(
  c: Pick<Contribution, 'addon' | 'addonTitle' | 'key'>,
  reread: (then?: () => void) => void,
): PageActions {
  const auth = useAuth();
  // The token the page holds: the provider's user at this render.
  const bearer = auth.user?.access_token ?? null;
  const bearerNow = useRef<string | null>(null);
  bearerNow.current = bearer;
  const [, changed] = useState(0);
  const runs = useRef<ActionRuns | null>(null);
  const [asking, setAsking] = useState<{ action: ContentAction; from: HTMLElement | null; sent: SentFrom; offered: Offered } | null>(null);
  const [failure, setFailure] = useState<{ sentence: string; at: number } | null>(null);
  // Where the focus goes back to once an action came to something, and
  // whether that is now - or once the content was read again.
  const back = useRef<{ from: SentFrom; now: boolean } | null>(null);
  // An action whose sign-in expired: the token refused, and, once the
  // sign-in renewed, the wait for the renewed token (resendRenewed).
  const [expired, setExpired] = useState(false);
  const again = useRef<{ action: ContentAction; from: HTMLElement | null; refused: string; resend: Resend | null } | null>(null);

  // One set of actions for as long as the page shows: what one comes to
  // after the page went settles nothing.
  useEffect(() => {
    const r = actionRuns(() => changed((n) => n + 1));
    runs.current = r;
    return () => {
      r.stop();
      runs.current = null;
      again.current?.resend?.stop();
      again.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const b = back.current;
    if (!b || !b.now) return;
    back.current = null;
    focusBack(b.from);
  });

  // The question of an action no longer offered goes, and nothing is sent: a
  // read draws the row or page anew, and its effects run before this one, so
  // the dialog is gone before anybody can confirm it. After the effect above:
  // the focus goes back once the dialog is gone.
  useLayoutEffect(() => {
    if (!asking || asking.offered(asking.action)) return;
    back.current = { from: asking.sent, now: true };
    setAsking(null);
  });

  const failed = useCallback(
    (refused: boolean, from: SentFrom) => {
      setFailure({ sentence: actionFailed(refused, c.addonTitle), at: Date.now() });
      back.current = { from, now: true };
    },
    [c.addonTitle],
  );

  const settle = useCallback(
    (action: ContentAction, from: SentFrom, bearer: string) => (outcome: ActionOutcome) => {
      if (outcome.done) {
        setFailure(null);
        ACTION_TOASTS.show(outcome.toast);
        back.current = { from, now: false };
        reread(() => {
          if (back.current) back.current = { from, now: true };
          changed((n) => n + 1);
        });
        return;
      }
      if (signedOut(outcome)) {
        again.current = { action, from: from.el, refused: bearer, resend: null };
        setExpired(true);
        return;
      }
      failed(outcome.refused, from);
      // The contribution may be gone: the list says so at its next read.
      if (outcome.status === 404) readContributionsAgain();
    },
    [failed, reread],
  );

  const send = useCallback(
    (action: ContentAction, el: HTMLElement | null, bearer = bearerNow.current) => {
      const r = runs.current;
      // While a sign-in renews, the page's token is the one refused.
      if (!r || again.current || !bearer || !tabMayWrite(bearer)) return;
      const languages = acceptLanguage(typeof navigator === 'undefined' ? [] : navigator.languages);
      r.run(
        action,
        () => withinTime(WINDOW_TIMERS, ACTION_TIMEOUT_MS, (signal) => sendAction((path, init) => fetch(path, init), c, action, bearer, languages, signal)),
        settle(action, sentFrom(el), bearer),
      );
    },
    [c, settle],
  );

  // The sign-in renewed: the action is sent again, once, when the renewed
  // token is the page's (resendRenewed) - at once where it is already, else
  // at the render that brings it. Going to sign-in leaves the page; where the
  // sign-in service can't be reached, or refuses even a sign-in just made, the
  // banner says the addon didn't answer, or refused it.
  const signIn = useSignInAgain(expired, () => {
    setExpired(false);
    const a = again.current;
    if (!a || a.resend) return;
    a.resend = resendRenewed(WINDOW_TIMERS, ACTION_TIMEOUT_MS, a.refused, tabMayWrite, (how) => {
      if (again.current === a) again.current = null;
      if (how.to === 'send') send(a.action, a.from, how.bearer);
      else if (how.to === 'give-up') failed(false, sentFrom(a.from));
      else changed((n) => n + 1);
    });
    a.resend.bearer(bearerNow.current);
  });
  useEffect(() => {
    again.current?.resend?.bearer(bearer);
  }, [bearer]);
  useEffect(() => {
    if (signIn !== 'unreachable' && signIn !== 'sign-in-refused') return;
    const a = again.current;
    again.current = null;
    setExpired(false);
    failed(signIn === 'sign-in-refused', sentFrom(a?.from ?? null));
  }, [signIn, failed]);

  /** Whether an action's button rests: sent now, or waiting for its sign-in. */
  const busy = (action: ContentAction) => (runs.current?.busy(action) ?? false) || (again.current !== null && actionId(again.current.action) === actionId(action));

  return {
    onAction: (action, from, offered) => {
      if (busy(action)) return;
      if (questionOf(action)) {
        setAsking({ action, from, sent: sentFrom(from), offered });
        return;
      }
      send(action, from);
    },
    busy,
    asking: asking ? questionOf(asking.action) : null,
    askedFrom: asking?.from ?? null,
    confirm: () => {
      const a = asking;
      setAsking(null);
      if (a) send(a.action, a.from);
    },
    cancel: () => setAsking(null),
    failure,
  };
}
