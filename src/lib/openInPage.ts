// A page opened in this document, without a load (App.tsx does it): what a
// click or a connection made here goes on to hold. The entry is marked as
// opened from the app, so the player's back goes one step back
// (lib/playerBack.ts).

export const IN_APP = 'chinoFromApp';

/** Opens `path`, and returns the call that takes it back. */
export type Opener = (path: string) => () => void;

let opener: Opener | null = null;

export function takePages(open: Opener): () => void {
  opener = open;
  return () => {
    if (opener === open) opener = null;
  };
}

/** null before the app is up. */
export function openInPage(path: string): (() => void) | null {
  return opener?.(path) ?? null;
}

export function openedInApp(state: unknown): boolean {
  return !!state && typeof state === 'object' && (state as Record<string, unknown>)[IN_APP] === true;
}
