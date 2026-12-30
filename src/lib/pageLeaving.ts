// Whether this page is just being left for another document: a `start` that
// comes then would end with it (spec/portal/people.md, A person's own
// devices). A download or a step within the document is no leaving.

/** A navigation that left no other page behind after this long was none. */
const STILL_HERE_MS = 10_000;

interface Navigating extends Event {
  destination: { sameDocument: boolean };
  downloadRequest: string | null;
}

let leavingSince: number | null = null;

export function pageLeaving(now = Date.now()): boolean {
  return leavingSince !== null && now - leavingSince < STILL_HERE_MS;
}

/** Call once; returns the call that stops watching. */
export function watchLeaving(
  target: EventTarget = window,
  navigation: EventTarget | undefined = (window as unknown as { navigation?: EventTarget }).navigation,
): () => void {
  const navigate = (e: Event) => {
    const n = e as Navigating;
    if (!n.destination.sameDocument && !n.downloadRequest) leavingSince = Date.now();
  };
  const hide = () => {
    leavingSince = Date.now();
  };
  const show = (e: Event) => {
    if ((e as PageTransitionEvent).persisted) leavingSince = null;
  };
  navigation?.addEventListener('navigate', navigate);
  target.addEventListener('pagehide', hide);
  target.addEventListener('pageshow', show);
  return () => {
    navigation?.removeEventListener('navigate', navigate);
    target.removeEventListener('pagehide', hide);
    target.removeEventListener('pageshow', show);
    leavingSince = null;
  };
}
