// The five playback settings kept with the account (docs/chino, settings
// 16.4.9; 16.C34): audio, subtitles, auto-skip intros, auto-play next episode
// and the countdown, by chino-api (`GET` and `PATCH /api/v1/me/settings`),
// where the server says `features.playback_settings` in /api/config.
//
// This browser keeps a copy per account, by the account's subject, in
// localStorage `chino:playbackSettings:<subject>`: the server's last answer
// (`known`), the changes not yet taken by the server (`waiting`), and a count
// per field (`rev`) that says whether the field changed while a request was
// out. Every tab of the browser reads and writes that one copy, a field at a
// time, so one tab never undoes another's change. A waiting change stands
// before the server's answer, is sent before the next read, and goes only
// once the server took it (200) or refused it (400). The copy goes when the
// account leaves the browser (`forget`).
//
// A choice made on this device before (lib/settings.ts) is sent once, for one
// account: the one the app first sees here (`claim`), after its first read,
// only for fields the server answers null, and only where it differs from the
// web's first value before this change.
//
// A tab stays with the account it was loaded for (lib/tabAccount.ts): a
// request goes only with a bearer the tab may write with, whose subject is
// the account the request is for. Pure: accountSettings.test.ts runs it
// under node --test.

import { languageTag } from './languages.ts';
import { HttpError } from './loadFailure.ts';
import { subjectOf } from './streamTokenCache.ts';

export const FIELDS = ['audio_language', 'subtitle_language', 'auto_skip_intro', 'auto_play_next', 'countdown_seconds'] as const;
export type Field = (typeof FIELDS)[number];

/** The five settings as chino-api has them; null while never chosen. */
export interface Values {
  audio_language: string | null;
  subtitle_language: string | null;
  auto_skip_intro: boolean | null;
  auto_play_next: boolean | null;
  countdown_seconds: number | null;
}

export type Choices = { [F in Field]?: NonNullable<Values[F]> };

export const NOTHING_CHOSEN: Values = {
  audio_language: null,
  subtitle_language: null,
  auto_skip_intro: null,
  auto_play_next: null,
  countdown_seconds: null,
};

export const COPY_PREFIX = 'chino:playbackSettings:';
export const CLAIM_KEY = 'chino:settingsChoiceBefore';

/** A language setting's value as chino-api takes it: its own word
 *  ("original" for the audio, "off" for the subtitles), else the shortest tag
 *  ("eng" is "en", "ger" is "de"); null where the value names no language. */
export function wireLanguage(value: unknown, field: 'audio_language' | 'subtitle_language'): string | null {
  if (typeof value !== 'string') return null;
  const word = value.trim().toLowerCase();
  if (field === 'audio_language' && (word === 'orig' || word === 'original')) return 'original';
  if (field === 'subtitle_language' && word === 'off') return 'off';
  // The other field's word is no language, though it has the form of a tag.
  if (word === 'off' || word === 'orig') return null;
  const tag = languageTag(value);
  return tag && tag.length <= 35 ? tag : null;
}

/**
 * The choices a person made on this device, from what the web kept before
 * (`chino:settings:v1`, as stored): the web wrote every setting when one
 * changed, so a value is a choice only where it differs from its first value
 * then - eng for both languages, both switches on, 3 seconds.
 */
export function choicesBefore(stored: string | null): Choices {
  let kept: {
    audio?: { preferredLang?: unknown };
    subtitles?: { preferredLang?: unknown };
    binge?: { autoSkipIntro?: unknown; autoPlayNext?: unknown; countdownSec?: unknown };
  };
  try {
    kept = JSON.parse(stored ?? 'null') ?? {};
  } catch {
    return {};
  }
  const out: Choices = {};
  const audio = wireLanguage(kept.audio?.preferredLang, 'audio_language');
  if (audio && audio !== 'en') out.audio_language = audio;
  const subtitles = wireLanguage(kept.subtitles?.preferredLang, 'subtitle_language');
  if (subtitles && subtitles !== 'en') out.subtitle_language = subtitles;
  if (kept.binge?.autoSkipIntro === false) out.auto_skip_intro = false;
  if (kept.binge?.autoPlayNext === false) out.auto_play_next = false;
  const seconds = kept.binge?.countdownSec;
  const n = typeof seconds === 'number' ? seconds : typeof seconds === 'string' && seconds.trim() ? Number(seconds) : NaN;
  if (Number.isFinite(n)) {
    const counted = Math.min(15, Math.max(1, Math.round(n)));
    if (counted !== 3) out.countdown_seconds = counted;
  }
  return out;
}

function valid(field: Field, v: unknown): boolean {
  if (v === null) return true;
  if (field === 'countdown_seconds') return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 15;
  if (field === 'auto_skip_intro' || field === 'auto_play_next') return typeof v === 'boolean';
  return typeof v === 'string' && v !== '';
}

/** The five fields of an answer of GET or PATCH /api/v1/me/settings; an
 *  answer without one of them fails as the request would. */
export function settingsAnswer(body: unknown): Values {
  const o = (body ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const field of FIELDS) {
    if (!valid(field, o[field])) throw new SyntaxError(`the settings answer has no ${field}`);
    out[field] = o[field];
  }
  return out as unknown as Values;
}

interface Copy {
  /** Which keeping this is: a request's answer is kept only in the copy it
   *  was asked for, never in one made anew after the account left. */
  born: string;
  known: Partial<Values>;
  waiting: Choices;
  rev: Partial<Record<Field, number>>;
}

interface Claim {
  /** The account the device's earlier choice is for; '' once it is gone. */
  to: string;
  done: boolean;
}

/** What the tab shows for its account. */
export interface AccountView {
  /** What is chosen: a waiting change, else the server's answer, else the
   *  device's earlier choice where it is still to be sent; null for never. */
  chosen: Values;
  /** The fields the server refused to change, until changed again. */
  refused: Partial<Record<Field, unknown>>;
}

export interface AccountSettingsParts {
  /** The server says `features.playback_settings`. */
  offered(): boolean;
  /** The tab's bearer now. */
  bearer(): string | null;
  /** Whether a request with `bearer` may go from this tab: its account. */
  mayWrite(bearer: string): boolean;
  /** GET /api/v1/me/settings. */
  get(bearer: string): Promise<{ status: number; body: unknown }>;
  /** PATCH /api/v1/me/settings with `body`. */
  patch(bearer: string, body: Choices): Promise<{ status: number; body: unknown }>;
  /** localStorage, null where the browser gives none. */
  local: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** What the device kept before (`chino:settings:v1`), as stored. */
  deviceKept(): string | null;
}

export interface AccountSettings {
  /** The setting for the tab's account, null where it has none; the same
   *  object while unchanged. */
  view(): AccountView | null;
  subscribe(listener: () => void): () => void;
  /** The tab's account is here: it takes the device's earlier choice where
   *  no account has yet. */
  claim(): void;
  /** Sends what waits, then reads the account's settings again. */
  read(): Promise<void>;
  /** A person's change: applied at once, then sent, that field alone. */
  change<F extends Field>(field: F, value: NonNullable<Values[F]>): Promise<void>;
  /** A change waits for the server. */
  waiting(): boolean;
  /** A storage event from another tab of this browser. */
  heard(key: string | null, value: string | null): void;
  /** The account `subject` leaves this browser: its copy goes, what waits
   *  among it. */
  forget(subject: string | null): void;
}

export function accountSettings(parts: AccountSettingsParts): AccountSettings {
  // Where the browser's storage is off or full, this tab keeps the values.
  const memory = new Map<string, string>();
  function getItem(key: string): string | null {
    const own = memory.get(key);
    if (own !== undefined) return own;
    try {
      return parts.local?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  function setItem(key: string, value: string): void {
    try {
      if (!parts.local) throw new Error('no storage');
      parts.local.setItem(key, value);
      memory.delete(key);
    } catch {
      memory.set(key, value);
    }
  }
  function removeItem(key: string): void {
    memory.delete(key);
    try {
      parts.local?.removeItem(key);
    } catch {
      /* storage off */
    }
  }
  function json<T>(key: string): T | null {
    try {
      return JSON.parse(getItem(key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  }

  const refused = new Map<string, Partial<Record<Field, unknown>>>();
  // The accounts that left this browser, here or in another tab.
  const gone = new Set<string>();
  // One request at a time per account, in the order asked.
  const queues = new Map<string, Promise<void>>();
  const reads = new Map<string, Promise<void>>();
  const listeners = new Set<() => void>();
  let shown: { key: string; view: AccountView } | null = null;

  const changed = () => listeners.forEach((listener) => listener());

  function load(subject: string): Copy | null {
    const c = json<Copy>(COPY_PREFIX + subject);
    return c && c.born && c.known && c.waiting && c.rev ? c : null;
  }
  const save = (subject: string, copy: Copy) => setItem(COPY_PREFIX + subject, JSON.stringify(copy));
  function ensure(subject: string): Copy {
    const kept = load(subject);
    if (kept) return kept;
    const born = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const copy: Copy = { born, known: {}, waiting: {}, rev: {} };
    save(subject, copy);
    return copy;
  }
  const bump = (copy: Copy, field: Field) => {
    copy.rev[field] = (copy.rev[field] ?? 0) + 1;
  };

  /** The tab's account: the subject of a bearer it may write with. */
  function mine(): { subject: string; bearer: string } | null {
    const bearer = parts.bearer();
    if (!bearer || !parts.mayWrite(bearer)) return null;
    const subject = subjectOf(bearer);
    return subject && !gone.has(subject) ? { subject, bearer } : null;
  }
  /** The bearer for a request of `subject`'s, or null where the tab's is no
   *  longer that account's: two accounts never mix. */
  function bearerOf(subject: string): string | null {
    const who = mine();
    return who && who.subject === subject ? who.bearer : null;
  }

  function claim(): void {
    const who = mine();
    if (who && !json<Claim>(CLAIM_KEY)) setItem(CLAIM_KEY, JSON.stringify({ to: who.subject, done: false } satisfies Claim));
  }

  /** The device's earlier choice still to be sent for `subject`. */
  function before(subject: string): Choices {
    const c = json<Claim>(CLAIM_KEY);
    return c && c.to === subject && !c.done ? choicesBefore(parts.deviceKept()) : {};
  }

  function view(): AccountView | null {
    const who = mine();
    if (!parts.offered() || !who) return null;
    const copy = load(who.subject);
    const earlier = before(who.subject);
    const chosen: Record<string, unknown> = {};
    for (const field of FIELDS) {
      chosen[field] = copy?.waiting[field] ?? copy?.known[field] ?? earlier[field] ?? null;
    }
    const no = refused.get(who.subject) ?? {};
    const key = JSON.stringify([who.subject, chosen, Object.keys(no)]);
    if (shown?.key !== key) shown = { key, view: { chosen: chosen as unknown as Values, refused: { ...no } } };
    return shown.view;
  }

  /** Sends what waits for `subject`, a field at a time; stops where the
   *  server can't be reached, and what waits stays. */
  async function send(subject: string): Promise<void> {
    // Bounded: a field changed while it is sent goes again, but not forever.
    for (let i = 0; i < 4 * FIELDS.length; i++) {
      const bearer = bearerOf(subject);
      const copy = load(subject);
      if (!bearer || !copy) return;
      const field = FIELDS.find((f) => copy.waiting[f] !== undefined);
      if (!field) return;
      const value = copy.waiting[field]!;
      const rev = copy.rev[field];
      let answer: { status: number; body: unknown };
      let kept: Values | null = null;
      try {
        answer = await parts.patch(bearer, { [field]: value });
        if (answer.status === 200) kept = settingsAnswer(answer.body);
        else if (answer.status !== 400) return;
      } catch {
        return;
      }
      const now = load(subject);
      if (!now || now.born !== copy.born) return;
      const since = now.rev[field] !== rev;
      if (kept) {
        if (!since) {
          delete now.waiting[field];
          (now.known as Record<string, unknown>)[field] = kept[field];
          bump(now, field);
        } else if (now.waiting[field] === undefined && now.known[field] != null && now.known[field] !== value) {
          // Another tab's later change was taken before this one: the
          // server may hold this one now, so the later goes again.
          (now.waiting as Record<string, unknown>)[field] = now.known[field];
        }
      } else if (!since) {
        // Refused: the change is dropped, the setting goes back.
        delete now.waiting[field];
        bump(now, field);
        refused.set(subject, { ...refused.get(subject), [field]: new HttpError(400, 'settings') });
      }
      save(subject, now);
      changed();
    }
  }

  async function ask(subject: string): Promise<void> {
    await send(subject);
    const bearer = bearerOf(subject);
    if (!bearer) return;
    const copy = ensure(subject);
    let values: Values;
    try {
      const answer = await parts.get(bearer);
      if (answer.status !== 200) return;
      values = settingsAnswer(answer.body);
    } catch {
      return; // Not read: the last known values stay.
    }
    const now = load(subject);
    if (!now || now.born !== copy.born) return;
    const c = json<Claim>(CLAIM_KEY);
    const earlier = before(subject);
    for (const field of FIELDS) {
      // Changed or saved while this read was out: its answer is older.
      if (now.rev[field] !== copy.rev[field]) continue;
      (now.known as Record<string, unknown>)[field] = values[field];
      if (values[field] === null && now.waiting[field] === undefined && earlier[field] !== undefined) {
        (now.waiting as Record<string, unknown>)[field] = earlier[field];
      }
    }
    save(subject, now);
    if (c && c.to === subject && !c.done) setItem(CLAIM_KEY, JSON.stringify({ to: subject, done: true } satisfies Claim));
    changed();
    await send(subject);
  }

  function queued(subject: string, job: () => Promise<void>): Promise<void> {
    const next = (queues.get(subject) ?? Promise.resolve()).then(job).catch(() => undefined);
    queues.set(subject, next);
    return next;
  }

  return {
    view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    claim,
    read() {
      const who = mine();
      if (!who) return Promise.resolve();
      claim();
      if (!parts.offered()) return Promise.resolve();
      const subject = who.subject;
      // A read not yet begun serves this one too.
      const pending = reads.get(subject);
      if (pending) return pending;
      const read = queued(subject, () => {
        reads.delete(subject);
        return ask(subject);
      });
      reads.set(subject, read);
      return read;
    },
    change(field, value) {
      const who = mine();
      if (!parts.offered() || !who) return Promise.resolve();
      const copy = ensure(who.subject);
      (copy.waiting as Record<string, unknown>)[field] = value;
      bump(copy, field);
      save(who.subject, copy);
      const no = { ...refused.get(who.subject) };
      delete no[field];
      refused.set(who.subject, no);
      changed();
      return queued(who.subject, () => send(who.subject));
    },
    waiting() {
      const who = mine();
      const copy = who ? load(who.subject) : null;
      return parts.offered() && !!copy && Object.keys(copy.waiting).length > 0;
    },
    heard(key, value) {
      if (!key || (key !== CLAIM_KEY && !key.startsWith(COPY_PREFIX))) return;
      if (key !== CLAIM_KEY) {
        const subject = key.slice(COPY_PREFIX.length);
        if (value === null) {
          gone.add(subject);
          refused.delete(subject);
        } else {
          gone.delete(subject);
        }
      }
      changed();
    },
    forget(subject) {
      if (!subject) return;
      gone.add(subject);
      refused.delete(subject);
      removeItem(COPY_PREFIX + subject);
      // Its claim on the device's earlier choice goes with it: a later
      // account gets nothing.
      if (json<Claim>(CLAIM_KEY)?.to === subject) setItem(CLAIM_KEY, JSON.stringify({ to: '', done: true } satisfies Claim));
      changed();
    },
  };
}
