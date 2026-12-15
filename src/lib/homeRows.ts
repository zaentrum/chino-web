// The rows of home the person switched off (docs/chino, home 4.6.2, 4.C26;
// settings 16.C28): the group home in settings has one switch for each row,
// and home leaves out a row that is switched off, as it does a row with
// nothing in it.
//
// The choice is the account's, kept by chino-api (`GET` and `PATCH
// /api/v1/me/settings`, `home_rows_hidden`): the list of the rows' ids that
// are switched OFF, empty while every row shows. A switch sends only the row
// it changed, `{"home_rows_hidden": {"add": [...], "remove": [...]}}`, one
// request at a time and in the order of the changes; the answer is the saved
// list. A failed save drops what waited behind it and the switches and home
// go back to the last saved choice. This browser keeps a copy
// of each account's last answer by its subject, in localStorage
// `chino:homeRowsHidden:<subject>`, as lib/watchlistKinds.ts does for
// Separate movies and shows: home and settings are drawn with it at once,
// the choice is read again, the account's other tabs follow a save, and the
// copy goes when the account leaves the browser. Pure: homeRows.test.ts runs
// it under node --test.

import { HOME_ROWS } from './chromeWords.ts';
import { subjectOf } from './streamTokenCache.ts';
import { READ_BOUND_MS } from './watchlistKinds.ts';

/** A row's id, as the server keeps it in `home_rows_hidden`. */
export type HomeRowId = 'continue-watching' | 'next-up' | 'recently-added-movies' | 'recently-added-shows' | 'top-rated';

/** The five rows in their order (docs/chino, home 4.6.2), each with its
 *  name: the switch is named as the row is. */
export const HOME_ROW_CHOICES: readonly { id: HomeRowId; label: string }[] = [
  { id: 'continue-watching', label: HOME_ROWS.continueWatching },
  { id: 'next-up', label: HOME_ROWS.nextUp },
  { id: 'recently-added-movies', label: HOME_ROWS.recentMovies },
  { id: 'recently-added-shows', label: HOME_ROWS.recentShows },
  { id: 'top-rated', label: HOME_ROWS.topRated },
];

/** The group and the line of each switch (docs/chino, settings 16.9, 16.C28). */
export const HOME_ROWS_GROUP = 'home';
export const HOME_GROUP_LINE =
  'Choose which rows home shows. Your choice goes with your account, to every device you sign in on.';
/** Home with every row switched off and no hero (docs/chino, 4.C26, 4.9). */
export const HOME_SWITCHED_OFF = {
  title: 'nothing on home',
  sentence: 'Every row is switched off in settings.',
  action: 'manage home',
} as const;

/** A stored copy's key is this and the account's subject. */
export const HOME_ROWS_PREFIX = 'chino:homeRowsHidden:';

type ChoiceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The ids of an array, those of the five rows only, once each. */
function known(list: unknown[]): string[] {
  return HOME_ROW_CHOICES.map((c) => c.id as string).filter((id) => list.includes(id));
}

/**
 * The rows switched off in an answer of GET or PATCH /api/v1/me/settings:
 * its `home_rows_hidden`. An answer without a list there is no answer of
 * the choice and fails as a read or a save that failed does; an id of no
 * row of this app is left out.
 */
export function settingsHidden(body: unknown): string[] {
  const value = (body as { home_rows_hidden?: unknown } | null)?.home_rows_hidden;
  if (!Array.isArray(value)) throw new SyntaxError('the settings answer has no home_rows_hidden');
  return known(value);
}

/** The copy kept for `subject`: its last answer, null where there is none. */
export function storedHidden(local: ChoiceStorage | null, subject: string): string[] | null {
  try {
    const raw = local?.getItem(HOME_ROWS_PREFIX + subject);
    if (!raw) return null;
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? known(list) : null;
  } catch {
    return null;
  }
}

function keepHidden(local: ChoiceStorage | null, subject: string, hidden: string[]): void {
  try {
    local?.setItem(HOME_ROWS_PREFIX + subject, JSON.stringify(hidden));
  } catch {
    /* storage off: the choice is this tab's until it closes */
  }
}

/** Whether home draws the row `id`: it is not one the person switched off.
 *  The row is then left out as one with nothing in it is; the others keep
 *  their order and the hero is no row (docs/chino, home 4.C26). */
export function rowShown(hidden: readonly string[], id: HomeRowId): boolean {
  return !hidden.includes(id);
}

/** The body of a save of one row: the row `id` is to show or not. */
export function patchBody(id: string, show: boolean): { home_rows_hidden: { add: string[]; remove: string[] } } {
  return { home_rows_hidden: show ? { add: [], remove: [id] } : { add: [id], remove: [] } };
}

/**
 * Home would show nothing because of the switches (docs/chino, 4.C26): the
 * hero has gone, and every row that has titles is switched off - there is at
 * least one. `rows` says how many titles each row has; a library with none
 * keeps its own state.
 */
export function homeSwitchedOff(hero: boolean, rows: Record<HomeRowId, number>, hidden: readonly string[]): boolean {
  if (hero) return false;
  const filled = HOME_ROW_CHOICES.filter((c) => rows[c.id] > 0);
  return filled.length > 0 && filled.every((c) => hidden.includes(c.id));
}

/** What the tab shows of the choice, for its account. */
export interface HomeRowsState {
  /** The rows switched off as the person has them: the last saved choice
   *  with the changes still waiting to be saved, which the switches and home
   *  show at once; the saved choice alone after a save failed. */
  hidden: readonly string[];
  /** It is being read again. */
  reading: boolean;
  /** A save is out or waiting. */
  saving: boolean;
  /** Why the last save failed, until a switch is used again. */
  saveFailed: unknown;
}

const NOBODY: HomeRowsState = { hidden: [], reading: false, saving: false, saveFailed: null };

export interface HomeRowsParts {
  /** The server says `features.home_rows`. */
  offered(): boolean;
  /** The tab's bearer now. */
  bearer(): string | null;
  /** Whether a request with `bearer` may go from this tab: its account. */
  mayWrite(bearer: string): boolean;
  /** GET /api/v1/me/settings: the account's `home_rows_hidden`. */
  read(bearer: string): Promise<string[]>;
  /** PATCH /api/v1/me/settings: the row `id` shows or not; answers the list
   *  as kept. */
  save(bearer: string, id: string, show: boolean): Promise<string[]>;
  /** localStorage, null where the browser gives none. */
  local: ChoiceStorage | null;
  /** Settles after `ms`: the bound of a read (READ_BOUND_MS). */
  wait?: (ms: number) => Promise<void>;
}

export interface HomeRows {
  /** The choice for the tab's account; the same object while unchanged. */
  state(): HomeRowsState;
  /** The rows home leaves out: none where the server doesn't offer the choice. */
  hiddenNow(): readonly string[];
  subscribe(listener: () => void): () => void;
  /** Reads the choice again: it may have changed on another device. */
  read(): Promise<void>;
  /** A switch pressed: the row `id` is to show or not; the change is saved
   *  after those before it. */
  press(id: string, show: boolean): Promise<void>;
  /** A storage event from another tab of this browser. */
  heard(key: string | null, value: string | null): void;
  /** The copy of `subject`'s choice goes, and what this tab holds of it. */
  forget(subject: string | null): void;
}

export function homeRows(parts: HomeRowsParts): HomeRows {
  // What the server answered in this tab, per subject.
  const answered = new Map<string, string[]>();
  const reading = new Map<string, number>();
  // Per subject, the changes waiting for their turn, and the choice they
  // make of the last saved one.
  const queued = new Map<string, { id: string; show: boolean }[]>();
  const wanted = new Map<string, string[]>();
  const draining = new Set<string>();
  const saveFailed = new Map<string, unknown>();
  // Counts the reads and saves begun; per subject, the count at the save
  // kept last or at its leaving: a read begun before keeps nothing.
  let asks = 0;
  const readsFrom = new Map<string, number>();
  // Per subject, the count at its leaving: a save begun before keeps nothing.
  const leftAt = new Map<string, number>();
  // The accounts that left this browser: nothing of theirs is read, sent or
  // kept again until another tab keeps their copy anew.
  const gone = new Set<string>();
  const wait = parts.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const listeners = new Set<() => void>();
  let snapshot: { subject: string | null; state: HomeRowsState } | null = null;

  function mine(): { subject: string; bearer: string } | null {
    const bearer = parts.bearer();
    if (!bearer || !parts.mayWrite(bearer)) return null;
    const subject = subjectOf(bearer);
    return subject ? { subject, bearer } : null;
  }

  function compute(subject: string | null): HomeRowsState {
    if (!subject) return NOBODY;
    return {
      hidden: wanted.get(subject) ?? answered.get(subject) ?? storedHidden(parts.local, subject) ?? [],
      reading: (reading.get(subject) ?? 0) > 0,
      saving: draining.has(subject),
      saveFailed: saveFailed.get(subject) ?? null,
    };
  }

  function same(a: HomeRowsState, b: HomeRowsState): boolean {
    return (
      a.hidden.join() === b.hidden.join() &&
      a.reading === b.reading &&
      a.saving === b.saving &&
      a.saveFailed === b.saveFailed
    );
  }

  function state(): HomeRowsState {
    const subject = mine()?.subject ?? null;
    const next = compute(subject);
    if (snapshot && snapshot.subject === subject && same(snapshot.state, next)) return snapshot.state;
    snapshot = { subject, state: next };
    return next;
  }

  function changed(): void {
    listeners.forEach((listener) => listener());
  }

  function keep(subject: string, hidden: string[]): void {
    if (gone.has(subject)) return;
    answered.set(subject, hidden);
    keepHidden(parts.local, subject, hidden);
  }

  function left(subject: string): void {
    gone.add(subject);
    answered.delete(subject);
    saveFailed.delete(subject);
    queued.delete(subject);
    wanted.delete(subject);
    leftAt.set(subject, ++asks);
    readsFrom.set(subject, asks);
  }

  return {
    state,
    hiddenNow: () => (parts.offered() ? state().hidden : []),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async read() {
      const who = mine();
      if (!parts.offered() || !who || gone.has(who.subject)) return;
      const ask = ++asks;
      reading.set(who.subject, (reading.get(who.subject) ?? 0) + 1);
      changed();
      try {
        // A read past its bound has failed: its answer keeps nothing.
        const bound = wait(READ_BOUND_MS).then((): never => {
          throw new Error('the read took too long');
        });
        bound.catch(() => undefined);
        const hidden = await Promise.race([parts.read(who.bearer), bound]);
        // A save begun after this read, or the account's leaving, wins.
        if ((readsFrom.get(who.subject) ?? 0) < ask) keep(who.subject, hidden);
      } catch {
        // Not read: the choice shown stays, and works.
      } finally {
        reading.set(who.subject, (reading.get(who.subject) ?? 1) - 1);
        changed();
      }
    },
    async press(id, show) {
      const who = mine();
      if (!parts.offered() || !who || gone.has(who.subject)) return;
      const { subject } = who;
      const now = compute(subject).hidden;
      // The switch changes at once; the save waits for the ones before it.
      wanted.set(subject, known(show ? now.filter((h) => h !== id) : [...now, id]));
      queued.set(subject, [...(queued.get(subject) ?? []), { id, show }]);
      saveFailed.delete(subject);
      readsFrom.set(subject, ++asks);
      changed();
      if (draining.has(subject)) return;
      draining.add(subject);
      changed();
      try {
        for (;;) {
          const next = queued.get(subject)?.[0];
          if (!next || gone.has(subject)) break;
          const ask = asks;
          // The bearer of this moment: a renewed one replaces the old.
          const b = mine();
          if (!b || b.subject !== subject) throw new Error('not signed in');
          const kept = await parts.save(b.bearer, next.id, next.show);
          if ((leftAt.get(subject) ?? 0) > ask) break;
          queued.set(subject, (queued.get(subject) ?? []).slice(1));
          keep(subject, kept);
          readsFrom.set(subject, ++asks);
          // What still waits is applied to the answer.
          const rest = queued.get(subject) ?? [];
          if (rest.length) {
            wanted.set(subject, known(rest.reduce((l, c) => (c.show ? l.filter((h) => h !== c.id) : [...l, c.id]), kept)));
          } else {
            wanted.delete(subject);
          }
          changed();
        }
      } catch (error) {
        // The switches and home go back to the last saved choice, and what
        // waited behind the change is dropped.
        queued.delete(subject);
        wanted.delete(subject);
        if (!gone.has(subject)) saveFailed.set(subject, error);
        readsFrom.set(subject, ++asks);
      } finally {
        draining.delete(subject);
        changed();
      }
    },
    heard(key, value) {
      if (!key || !key.startsWith(HOME_ROWS_PREFIX)) return;
      const subject = key.slice(HOME_ROWS_PREFIX.length);
      // Another tab's answer is the latest; its copy gone is the account's
      // leaving, signed out or deleted there.
      let list: string[] | null = null;
      try {
        const parsed: unknown = value ? JSON.parse(value) : null;
        list = Array.isArray(parsed) ? known(parsed) : null;
      } catch {
        list = null;
      }
      if (list) {
        gone.delete(subject);
        answered.set(subject, list);
        readsFrom.set(subject, ++asks);
      } else {
        left(subject);
      }
      changed();
    },
    forget(subject) {
      if (!subject) return;
      try {
        parts.local?.removeItem(HOME_ROWS_PREFIX + subject);
      } catch {
        /* storage off */
      }
      left(subject);
      changed();
    },
  };
}
