import { useEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { tabMayWrite } from '../auth/tabAccount';
import { deviceKind, deviceName, installationId } from '../lib/device';
import { PlaySession, type PlayKind, type PlaySessionState, type PlayTitle } from '../lib/playSession';

/** This tab, among this browser's: a new one for every page load. */
const TAB = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

/** What this app calls itself to the server. */
const CLIENT = 'chino-web';

function storage(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    return window[kind];
  } catch {
    return null;
  }
}

export interface PlaySessionHold {
  state: PlaySessionState;
  /** null until the first opening begins. */
  session: PlaySession | null;
}

/**
 * The play session of the player that is on the page (lib/playSession.ts):
 * opened once there is a title, told of every other it goes on to, closed as
 * the page goes or the player unmounts.
 */
export function usePlaySession(kind: PlayKind, title: PlayTitle | null): PlaySessionHold {
  const auth = useAuth();
  const bearerRef = useRef(auth.user?.access_token);
  bearerRef.current = auth.user?.access_token ?? bearerRef.current;
  const titleRef = useRef(title);
  titleRef.current = title;
  const [hold, setHold] = useState<PlaySessionHold>({ state: { kind: 'opening' }, session: null });
  const sessionRef = useRef<PlaySession | null>(null);
  const ready = !!title && !!auth.user?.access_token;

  useEffect(() => {
    if (!ready || !titleRef.current) return;
    const session = new PlaySession({
      kind,
      fetch: (url, init) => fetch(url, init),
      bearer: () => bearerRef.current,
      mayWrite: tabMayWrite,
      device: () => ({
        id: installationId(storage('localStorage')),
        name: deviceName(navigator.userAgent, navigator.maxTouchPoints),
        kind: deviceKind(navigator.userAgent, navigator.maxTouchPoints),
      }),
      client: CLIENT,
      tab: TAB,
      local: storage('localStorage'),
      session: storage('sessionStorage'),
    });
    sessionRef.current = session;
    const unsubscribe = session.subscribe((state) => setHold({ state, session }));
    void session.start(titleRef.current);
    const leave = () => session.close();
    // A page the browser kept and shows again (back to it): opened anew.
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) session.revive();
    };
    // A sleeping computer, a throttled or a frozen tab: a beat at once where
    // one is overdue.
    const seen = () => {
      if (document.visibilityState === 'visible') session.tick();
    };
    const online = () => session.tick();
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', seen);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', back);
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', seen);
      unsubscribe();
      session.close();
      sessionRef.current = null;
      setHold({ state: { kind: 'opening' }, session: null });
    };
  }, [kind, ready]);

  useEffect(() => {
    if (titleRef.current) sessionRef.current?.setTitle(titleRef.current);
  }, [title?.itemId, title?.extraId]);

  return hold;
}
