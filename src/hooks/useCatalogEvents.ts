import { useEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { devicesOffered } from '../lib/runtimeConfig';
import { onDeviceCatalog, useDevicesRefused } from './useDevices';

// Live catalog refresh. chino-api tails the pipeline's Kafka topics and pushes
// thin catalog.updated notifications over SSE (/api/v1/events); this hook
// bridges them to the app's existing window-event refresh pattern (like
// chino:lists-changed): bursts are debounced into a single 'chino:catalog-
// updated' dispatch, and data hooks refetch by bumping a generation counter.
//
// Implemented over fetch-streaming (EventSource can't send the bearer header).
// Reconnects with backoff; a successful reconnect also dispatches once, since
// events may have been missed while disconnected - also when it is a renewed
// sign-in that reconnects. A renewal that finds the stream open dispatches
// nothing: the grids would start at their first page again every few minutes.
// A token that has run out is not tried again once the server refuses it.
//
// Where the server says features.devices, the connection of hooks/useDevices.ts
// carries these events, and one connection serves the two: this hook then asks
// for none of its own, and only debounces what that one says. While the server
// refuses that connection, this hook's own route serves as before.

export const CATALOG_UPDATED = 'chino:catalog-updated';
const DEBOUNCE_MS = 1500;

/** Mount once (AuthGate). Connects the SSE bridge and dispatches CATALOG_UPDATED. */
export function useCatalogEvents() {
  // True while events may have been missed: from a stream that was lost,
  // refused or closed with a dispatch still pending, until one opens.
  const missed = useRef(false);
  const auth = useAuth();
  // Not with one that has run out, while the start renews it (AuthGate).
  const token = auth.isAuthenticated ? auth.user?.access_token : undefined;
  const refused = useDevicesRefused();
  const overDevices = devicesOffered() && !refused;
  const wasOver = useRef(overDevices);

  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let attempt = 0;
    let abort = new AbortController();
    let debounce: number | null = null;

    const dispatch = () => {
      if (debounce) window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        debounce = null;
        window.dispatchEvent(new Event(CATALOG_UPDATED));
      }, DEBOUNCE_MS);
    };

    // The devices connection says when the catalog changed, and when it may
    // have missed that. Refused, it may have since it was last heard.
    if (wasOver.current && !overDevices) missed.current = true;
    wasOver.current = overDevices;
    const heard = overDevices ? onDeviceCatalog(dispatch) : null;
    if (heard && missed.current) {
      missed.current = false;
      dispatch();
    }

    async function connect() {
      while (!stopped) {
        try {
          abort = new AbortController();
          const res = await fetch('/api/v1/events', {
            headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
            signal: abort.signal,
          });
          // Run out and refused: it stays refused, a renewed one starts anew.
          if (res.status === 401 && auth.user?.expired) {
            missed.current = true;
            return;
          }
          if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
          if (missed.current) dispatch(); // may have missed events while away
          missed.current = false;
          attempt = 0;
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
              const frame = buf.slice(0, i);
              buf = buf.slice(i + 2);
              if (frame.split('\n').some((l) => l.startsWith('data: '))) dispatch();
            }
          }
          throw new Error('stream ended');
        } catch {
          if (stopped) return;
          missed.current = true;
          attempt += 1;
          await new Promise((r) => setTimeout(r, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5))));
        }
      }
    }
    if (!heard) void connect();
    return () => {
      stopped = true;
      abort.abort();
      heard?.();
      if (debounce) {
        window.clearTimeout(debounce);
        missed.current = true;
      }
    };
  }, [token, overDevices]);
}

/**
 * useCatalogGen returns a counter that bumps on every CATALOG_UPDATED dispatch
 * (and on tab refocus — cheap staleness cover). Data hooks add it to their
 * fetch-effect deps to refetch when the catalog changes.
 */
export function useCatalogGen(): number {
  const [gen, setGen] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    // Coalescing bump: on a bfcache restore the browser dispatches
    // visibilitychange (visible) FIRST and pageshow(persisted) right
    // after it, back-to-back in the same task — so a stamp written in
    // onPageShow can never suppress the refocus handler (it already
    // ran). Instead, every bump request just sets `queued` and the
    // microtask after the task flushes at most ONE gen increment, so a
    // restore never double-fires the consuming hooks' fetches.
    let queued = false;
    const bump = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        setGen((g) => g + 1);
      });
    };
    const onVisible = () => {
      // refetch at most once per minute on refocus
      if (document.visibilityState === 'visible' && Date.now() - last.current > 60_000) {
        last.current = Date.now();
        bump();
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      // Navigations are full page loads, so pressing Back can restore the
      // page from the browser's back/forward cache: pre-navigation DOM and
      // state, no load, no fetch — 'Continue watching' would show its
      // pre-playback rows. persisted === true marks exactly that restore;
      // bump unconditionally (no throttle — the data is known-stale) so
      // every gen-consuming hook refetches. visibilitychange has ALREADY
      // fired by now; if it bumped, the coalescer folds this request into
      // that same single increment. Stamping `last` only refreshes the
      // refocus throttle window.
      if (e.persisted) {
        last.current = Date.now();
        bump();
      }
    };
    window.addEventListener(CATALOG_UPDATED, bump);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener(CATALOG_UPDATED, bump);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);
  return gen;
}
