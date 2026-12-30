import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from 'react-oidc-context';
import { oidcUserManager } from '../auth/oidc';
import { accessTokenOf, storedAccessToken, storedSignInKey } from '../auth/storedSignIn';
import { tabMayWrite } from '../auth/tabAccount';
import { deviceKind, deviceName, installationId } from '../lib/device';
import { endChoice, holdDevices } from '../lib/deviceHeld';
import { answerUrl, canAsk } from '../lib/devices';
import { DeviceConnection } from '../lib/deviceConnection';
import { DeviceTabs, NO_DEVICES, type Answer, type Channel, type DeviceState } from '../lib/deviceTabs';
import { onScreenChange, screenPlayer } from '../lib/devicePlayers';
import { PLAYING_TAB_KEY } from '../lib/playSession';
import { deviceMovesOffered, devicesOffered } from '../lib/runtimeConfig';
import { subjectOf } from '../lib/streamTokenCache';
import { TAB } from '../lib/tabId';
import { stripBase } from '../lib/basepath';
import type { StartReason, StartWish } from '../lib/deviceStart';
import { maySound, probeStart, startOffered } from '../lib/maySound';
import { openInPage } from '../lib/openInPage';
import { pageLeaving, watchLeaving } from '../lib/pageLeaving';
import { deviceCaps } from './useDeviceCaps';

// What this tab does for the person's other devices (lib/deviceTabs.ts),
// where the server says features.devices: one tab of the browser keeps the
// connection while it is in front or plays, every tab hears what it hears,
// and a player takes what is asked of it.

/** What this app calls itself to the server. */
const CLIENT = 'chino-web';
const CHANNEL = 'chino:devices';
/** localStorage: "0" where this browser doesn't show on the person's other
 *  devices. The browser's own, kept for no account. */
export const SHOWN_KEY = 'chino:devicesShown';
const SHOWN_CHANGED = 'chino:devices-shown';

function local(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The tab of this browser that opened a play session last. */
function playingTab(): string | null {
  try {
    return local()?.getItem(PLAYING_TAB_KEY) ?? null;
  } catch {
    return null;
  }
}

/** The tab's own, which the next page load has too. */
function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Where storage keeps nothing: the switch as it was last set on this page. */
let unkeptShown: boolean | null = null;

export function devicesShown(): boolean {
  try {
    const kept = local()?.getItem(SHOWN_KEY);
    if (kept !== null && kept !== undefined) return kept !== '0';
  } catch {
    /* storage off */
  }
  return unkeptShown ?? true;
}

export function setDevicesShown(shown: boolean): void {
  unkeptShown = shown;
  try {
    local()?.setItem(SHOWN_KEY, shown ? '1' : '0');
  } catch {
    /* storage off, or full */
  }
  window.dispatchEvent(new Event(SHOWN_CHANGED));
}

function subscribeShown(listener: () => void): () => void {
  window.addEventListener(SHOWN_CHANGED, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(SHOWN_CHANGED, listener);
    window.removeEventListener('storage', listener);
  };
}

export function useDevicesShown(): boolean {
  return useSyncExternalStore(subscribeShown, devicesShown);
}

// ---- what is known, for whoever draws it --------------------------------

let known: DeviceState = NO_DEVICES;
let refused = false;
const listeners = new Set<() => void>();
const catalogListeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(state: DeviceState): void {
  if (state === known) return;
  // "Nothing" is a new object each time it is said. React 18 can lose its note
  // of what a reader drew last (where one sets state while it renders, as the
  // bar does), and would take the same object for no news: the bar would stay.
  known = state === NO_DEVICES ? { ...NO_DEVICES } : state;
  listeners.forEach((l) => l());
}

export function devicesState(): DeviceState {
  return known;
}

/** Whether the connection has said anything on this page: until then the bar
 *  draws what the page before knew. */
export const devicesSaid = (): boolean => known !== NO_DEVICES;

/** `hear` at every word of the devices, as it comes; returns the call that
 *  stops it. */
export const onDeviceState = (hear: () => void): (() => void) => subscribe(hear);

export function useDeviceState(): DeviceState {
  return useSyncExternalStore(subscribe, devicesState);
}

function publishRefused(is: boolean): void {
  if (is === refused) return;
  refused = is;
  listeners.forEach((l) => l());
}

/** The server refuses this browser's connection for now. */
export function useDevicesRefused(): boolean {
  return useSyncExternalStore(subscribe, () => refused);
}

/** The catalog changed, as the devices connection says it (useCatalogEvents). */
export function onDeviceCatalog(listener: () => void): () => void {
  catalogListeners.add(listener);
  return () => {
    catalogListeners.delete(listener);
  };
}

// ---- the tab's part ------------------------------------------------------

function channel(): (Channel & { close(): void }) | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  const bc = new BroadcastChannel(CHANNEL);
  return {
    post: (message) => bc.postMessage(message),
    listen: (hear) => {
      const on = (e: MessageEvent) => hear(e.data);
      bc.addEventListener('message', on);
      return () => bc.removeEventListener('message', on);
    },
    close: () => bc.close(),
  };
}

/** A page cannot set the volume on an iPhone or iPad. */
function volumeSettable(): boolean {
  try {
    const video = document.createElement('video');
    video.volume = 0.5;
    return video.volume === 0.5;
  } catch {
    return false;
  }
}

function thisDevice() {
  return {
    device: {
      id: installationId(local()),
      name: deviceName(navigator.userAgent, navigator.maxTouchPoints),
      kind: deviceKind(navigator.userAgent, navigator.maxTouchPoints),
    },
    client: CLIENT,
    shown: devicesShown(),
    can: canAsk(volumeSettable(), deviceMovesOffered() ? { start: startOffered() } : null),
  };
}

/** Whether this device can have the title a start names: asked before one that
 *  plays here is left for it. */
async function look(wish: StartWish, token: string, signal: AbortSignal): Promise<StartReason | null> {
  const item = `/api/v1/items/${encodeURIComponent(wish.itemId)}`;
  const url = wish.extraId ? item : `${item}/play/info?${new URLSearchParams({ caps: deviceCaps() })}`;
  const r = await fetch(url, { signal, headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404 || r.status === 400) return 'title_not_found';
  if (!r.ok) return 'not_now';
  if (!wish.extraId) return null;
  const { extras } = (await r.json()) as { extras?: { id?: string }[] };
  return extras?.some((e) => e.id === wish.extraId) ? null : 'title_not_found';
}

/** Mount once (AuthGate). */
export function useDevices(): void {
  const auth = useAuth();
  const bearer = auth.isAuthenticated ? auth.user?.access_token : undefined;
  const bearerRef = useRef(bearer);
  bearerRef.current = bearer;
  // Of the sign-in held, run out or not: a renewal changes nothing here.
  const account = subjectOf(auth.user?.access_token);
  // Signed out, or in as another account, in another tab of this browser.
  const [elsewhere, setElsewhere] = useState(false);
  const tabsRef = useRef<DeviceTabs | null>(null);
  const given = useRef(bearer);

  useEffect(() => {
    setElsewhere(false);
    if (!account) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== storedSignInKey()) return;
      const token = e.key === null ? storedAccessToken() : accessTokenOf(e.newValue);
      setElsewhere(subjectOf(token) !== account);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [account]);

  useEffect(() => {
    if (!devicesOffered() || !account || elsewhere) return;
    /** The bearer a request may go with: this tab's account's, and the
     *  browser's still. */
    const may = () => {
      const token = bearerRef.current;
      if (!token || !tabMayWrite(token)) return undefined;
      const browser = subjectOf(storedAccessToken());
      return browser === null || browser === account ? token : undefined;
    };
    const between = channel();
    const tabs = new DeviceTabs({
      channel: between,
      account,
      tab: TAB,
      connection: (on) =>
        new DeviceConnection({
          fetch: (url, init) => fetch(url, init),
          bearer: may,
          renewBearer: async () => {
            const held = may();
            const next = (await oidcUserManager()?.signinSilent())?.access_token;
            // Only this account's, and only where the tab may still write.
            return held && next && next !== held && subjectOf(next) === account ? next : undefined;
          },
          body: thisDevice,
          clocks: () => ({ wall: Date.now(), steady: performance.now() }),
          random: Math.random,
          on,
        }),
      player: screenPlayer,
      // Loaded when a start comes: nothing of it in the first load.
      start: async (ask, holds, until, signal) => {
        const { startTitle } = await import('../lib/startTaker');
        return startTitle(ask, holds, until, signal, {
          screen: screenPlayer,
          maySound: () => maySound(),
          look: async (wish, limit) => {
            const token = may();
            return token ? look(wish, token, limit) : 'not_now';
          },
          open: openInPage,
          here: () => stripBase(window.location.pathname),
        });
      },
      leaving: pageLeaving,
      marked: playingTab,
      answer: (askId, answer: Answer) => {
        const token = may();
        if (!token) return;
        // keepalive: an ask that leaves the page is answered all the same.
        void fetch(answerUrl(askId), {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(answer),
          keepalive: true,
        }).catch(() => undefined);
      },
      clocks: () => ({ wall: Date.now(), steady: performance.now() }),
      random: Math.random,
      state: (state) => {
        // Before the bar draws it: a choice ends with its device.
        endChoice(session(), account, state);
        publish(state);
      },
      catalog: () => catalogListeners.forEach((l) => l()),
      refused: publishRefused,
    });
    tabsRef.current = tabs;
    given.current = bearerRef.current;
    const plays = () => tabs.playing(screenPlayer()?.playing() ?? false);
    const seen = () => tabs.seen(document.visibilityState === 'visible');
    const leave = () => {
      // For the next page's bar, which is drawn before it hears anything.
      if (may()) holdDevices(session(), account, devicesState(), Date.now());
      tabs.leave();
    };
    // A page the browser kept and shows again.
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      tabs.back();
      plays();
      seen();
    };
    const again = () => tabs.renew();
    const switched = (e: StorageEvent) => {
      if (e.key === SHOWN_KEY) tabs.renew();
    };
    // Which window of several is in front, for a start.
    window.addEventListener('focus', seen);
    const unleave = watchLeaving();
    // Where `can` depends on it: asked once, and said if the answer is yes.
    if (deviceMovesOffered()) {
      void probeStart().then((offered) => {
        if (offered) tabs.renew();
      });
    }
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    window.addEventListener('online', again);
    window.addEventListener(SHOWN_CHANGED, again);
    window.addEventListener('storage', switched);
    const unwatch = onScreenChange(plays);
    plays();
    seen();
    return () => {
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', back);
      window.removeEventListener('online', again);
      window.removeEventListener(SHOWN_CHANGED, again);
      window.removeEventListener('storage', switched);
      window.removeEventListener('focus', seen);
      unleave();
      unwatch();
      tabs.end();
      between?.close();
      tabsRef.current = null;
      publishRefused(false);
      publish(NO_DEVICES);
    };
  }, [account, elsewhere]);

  // A renewed sign-in: the next connection goes with it, before the server
  // ends this one with the old.
  useEffect(() => {
    if (!bearer || bearer === given.current) return;
    given.current = bearer;
    tabsRef.current?.renew(true);
  }, [bearer]);
}
