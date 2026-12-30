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
// once the server took it (200) or refused it (400 `<field>_invalid`). Any
// other answer says the server does not keep the settings now, as after a
// rollback: what waits stays, and the server's flag is asked again; where the
// flag is gone, also as the app starts, what waits is kept on the device too,
// which the tab shows from then on. The copy
// goes when the account leaves the browser (`forget`).
//
// A choice made on this device before (lib/settings.ts) is not a change the
// person makes: it is never among what waits. It is sent once, for one
// account - the first seen here while the server keeps the settings
// (`claim`) - only where it differs from the web's first value before this
// change, and only right after a read that answers null for the field. Where
// the device's value is an account's waiting change, kept there after a
// rollback, it is that account's and no other's: the claim says whose.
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
  /** The `rev` at which a waiting change was last kept on the device. */
  put?: Partial<Record<Field, number>>;
}

interface Claim {
  /** The account the device's earlier choice is for; '' once it is gone. */
  to: string;
  done: boolean;
  /** The fields of that choice there is nothing more to send for. */
  settled?: Field[];
  /** The fields whose value on the device is an account's waiting change, and
   *  whose: '' once it has left. No other account is sent it. */
  of?: Partial<Record<Field, string>>;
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
  /** Keeps a waiting change on the device too: the server keeps the settings
   *  no more, and the tab shows the device's. */
  keepOnDevice(field: Field, value: NonNullable<Values[Field]>): void;
  /** Asks the server again whether it keeps the settings, for `offered`. */
  askFlag?(): Promise<void>;
}

export interface AccountSettings {
  /** The setting for the tab's account, null where it has none; the same
   *  object while unchanged. */
  view(): AccountView | null;
  subscribe(listener: () => void): () => void;
  /** Sends what waits, then reads the account's settings again. */
  read(): Promise<void>;
  /** A person's change: applied at once, then sent, that field alone. Null
   *  where the account does not take it - no account, or a server that keeps
   *  none: then it is the device's to keep. */
  change<F extends Field>(field: F, value: NonNullable<Values[F]>): Promise<void> | null;
  /** Something waits for the server. */
  waiting(): boolean;
  /** A storage event from another tab of this browser. */
  heard(key: string | null, value: string | null): void;
  /** The account `subject` leaves this browser, signed out or `deleted`: its
   *  copy goes, what waits among it. */
  forget(subject: string | null, deleted?: boolean): void;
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

  const keepClaim = (c: Claim) => setItem(CLAIM_KEY, JSON.stringify(c));

  /** `subject` takes the device's earlier choice where no account has yet:
   *  only as it is read, which is where the server keeps the settings - while
   *  it keeps none they are the device's, and no account takes them. */
  function claim(subject: string): void {
    const c = json<Claim>(CLAIM_KEY);
    if (!c || (!c.to && !c.done)) keepClaim({ ...c, to: subject, done: false });
  }

  /** What of the device's earlier choice is left to send for `subject`. */
  function left(c: Claim, subject: string): Choices {
    const choices = choicesBefore(parts.deviceKept());
    for (const field of FIELDS) {
      const of = c.of?.[field];
      if (c.settled?.includes(field) || (of !== undefined && of !== subject)) delete choices[field];
    }
    return choices;
  }

  /** The device's value of `field` is from now `subject`'s waiting change, or
   *  with null the device's own again. */
  function onDevice(field: Field, subject: string | null): void {
    const c = json<Claim>(CLAIM_KEY) ?? { to: '', done: false };
    if (c.done || (subject === null && c.of?.[field] === undefined)) return;
    const of = { ...c.of };
    if (subject === null) delete of[field];
    else of[field] = subject;
    keepClaim({ ...c, of });
  }

  /** The device's earlier choice still to be sent for `subject`. */
  function before(subject: string): Choices {
    const c = json<Claim>(CLAIM_KEY);
    return c && c.to === subject && !c.done ? left(c, subject) : {};
  }

  /** Nothing more to send of the earlier choice for `subject`'s `field`; the
   *  claim is done once that goes for all of it. */
  function settle(subject: string, field: Field | null): void {
    const c = json<Claim>(CLAIM_KEY);
    if (!c || c.to !== subject || c.done) return;
    const settled = field ? [...(c.settled ?? []), field] : c.settled ?? [];
    const done = Object.keys(left({ ...c, settled }, subject)).length === 0;
    keepClaim({ to: subject, done, settled, ...(done ? {} : { of: c.of }) });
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

  /** Asks the flag again: the server answered `subject` as one that keeps
   *  nothing. As the flag goes, the tab turns to the device's settings, so
   *  what waits is kept there too: a change just made stays as set. It still
   *  waits, to be sent. */
  async function askAgain(subject: string): Promise<void> {
    const offered = parts.offered();
    await parts.askFlag?.();
    // Not where the account left meanwhile: its copy is gone.
    if (offered && !parts.offered() && bearerOf(subject)) {
      keepWaiting(subject);
    }
    changed();
  }

  /** What waits for `subject` is kept on the device, where it is not yet: the
   *  server keeps the settings no more. Once per change, so that a later
   *  choice on the device stays. */
  function keepWaiting(subject: string): void {
    const copy = load(subject);
    if (!copy) return;
    for (const field of FIELDS) {
      const value = copy.waiting[field];
      const rev = copy.rev[field] ?? 0;
      if (value === undefined || copy.put?.[field] === rev) continue;
      parts.keepOnDevice(field, value);
      onDevice(field, subject);
      copy.put = { ...copy.put, [field]: rev };
    }
    save(subject, copy);
  }

  /**
   * Sends `value` for `subject`'s `field`: a change that waits, or (`earlier`)
   * the device's earlier choice. False where the server did not decide on it:
   * not reached, or not keeping the settings; then nothing more is sent now.
   */
  async function deliver(subject: string, copy: Copy, field: Field, value: unknown, earlier: boolean): Promise<boolean> {
    const bearer = bearerOf(subject);
    if (!bearer) return false;
    const rev = copy.rev[field];
    let answer: { status: number; body: unknown };
    try {
      answer = await parts.patch(bearer, { [field]: value } as Choices);
    } catch {
      return false;
    }
    let kept: Values | null = null;
    if (answer.status === 200) {
      try {
        kept = settingsAnswer(answer.body);
      } catch {
        await askAgain(subject);
        return false;
      }
    } else if (answer.status !== 400 || (answer.body as { error?: unknown } | null)?.error !== `${field}_invalid`) {
      await askAgain(subject);
      return false;
    }
    const now = load(subject);
    if (!now || now.born !== copy.born) return false;
    const since = now.rev[field] !== rev;
    if (kept) {
      if (!since) {
        delete now.waiting[field];
        (now.known as Record<string, unknown>)[field] = kept[field];
        bump(now, field);
      } else if (now.waiting[field] === undefined && now.known[field] != null && now.known[field] !== value) {
        // Another tab's later change was taken before this one: the server
        // may hold this one now, so the later goes again.
        (now.waiting as Record<string, unknown>)[field] = now.known[field];
      }
    } else if (!since && !earlier) {
      // Refused: the change is dropped, the setting goes back. A refused
      // earlier choice is nobody's press, and is dropped without a word.
      delete now.waiting[field];
      bump(now, field);
      refused.set(subject, { ...refused.get(subject), [field]: new HttpError(400, 'settings') });
    }
    if (earlier) settle(subject, field);
    save(subject, now);
    changed();
    return true;
  }

  /** Sends what waits for `subject`, a field at a time. */
  async function send(subject: string): Promise<void> {
    // Bounded: a field changed while it is sent goes again, but not forever.
    for (let i = 0; i < 4 * FIELDS.length; i++) {
      const copy = load(subject);
      const field = copy && FIELDS.find((f) => copy.waiting[f] !== undefined);
      if (!copy || !field) return;
      if (!(await deliver(subject, copy, field, copy.waiting[field], false))) return;
    }
  }

  async function ask(subject: string): Promise<void> {
    await send(subject);
    const bearer = bearerOf(subject);
    if (!bearer || !parts.offered()) return;
    const copy = ensure(subject);
    let answer: { status: number; body: unknown };
    try {
      answer = await parts.get(bearer);
    } catch {
      return; // Not reached: the last known values stay.
    }
    let values: Values;
    try {
      if (answer.status !== 200) throw new HttpError(answer.status);
      values = settingsAnswer(answer.body);
    } catch {
      await askAgain(subject);
      return;
    }
    const now = load(subject);
    if (!now || now.born !== copy.born) return;
    for (const field of FIELDS) {
      // Changed or saved while this read was out: its answer is older.
      if (now.rev[field] !== copy.rev[field]) continue;
      (now.known as Record<string, unknown>)[field] = values[field];
    }
    save(subject, now);
    changed();
    // The earlier choice, field by field, where this read says never chosen.
    const earlier = before(subject);
    settle(subject, null);
    for (const field of FIELDS) {
      if (earlier[field] === undefined) continue;
      const latest = load(subject);
      if (!latest || latest.born !== copy.born) return;
      if (values[field] !== null) settle(subject, field);
      else if (latest.rev[field] === copy.rev[field] && latest.waiting[field] === undefined) {
        if (!(await deliver(subject, latest, field, earlier[field], true))) return;
      }
    }
    await send(subject);
  }

  function queued(subject: string, job: () => Promise<void>): Promise<void> {
    const next = (queues.get(subject) ?? Promise.resolve()).then(job).catch(() => undefined);
    queues.set(subject, next);
    return next;
  }

  function readNow(): Promise<void> {
    const who = mine();
    if (!who) return Promise.resolve();
    const subject = who.subject;
    claim(subject);
    // A read not yet begun serves this one too.
    const pending = reads.get(subject);
    if (pending) return pending;
    const read = queued(subject, () => {
      reads.delete(subject);
      return ask(subject);
    });
    reads.set(subject, read);
    return read;
  }

  return {
    view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read() {
      const who = mine();
      if (!who) return Promise.resolve();
      // A server updated while the app runs says so when asked again.
      if (!parts.offered()) {
        if (!parts.askFlag) return Promise.resolve();
        return parts.askFlag().then(() => {
          if (!parts.offered()) {
            // Set back while the app was closed: not where the account left.
            if (bearerOf(who.subject)) keepWaiting(who.subject);
            return undefined;
          }
          changed();
          return readNow();
        });
      }
      return readNow();
    },
    change(field, value) {
      const who = mine();
      if (!who) {
        // The press is the device's to keep, also where the account left.
        onDevice(field, null);
        return null;
      }
      if (!parts.offered()) {
        // A change that still waits from before a rollback gives way to
        // this later one, which the device keeps too.
        const waits = load(who.subject);
        if (waits?.waiting[field] !== undefined) {
          (waits.waiting as Record<string, unknown>)[field] = value;
          bump(waits, field);
          // The device keeps this press itself.
          waits.put = { ...waits.put, [field]: waits.rev[field] };
          save(who.subject, waits);
          onDevice(field, who.subject);
        } else {
          onDevice(field, null);
        }
        return null;
      }
      const copy = ensure(who.subject);
      (copy.waiting as Record<string, unknown>)[field] = value;
      bump(copy, field);
      save(who.subject, copy);
      settle(who.subject, field);
      const no = { ...refused.get(who.subject) };
      delete no[field];
      refused.set(who.subject, no);
      changed();
      return queued(who.subject, () => send(who.subject));
    },
    waiting() {
      const who = mine();
      if (!who) return false;
      const copy = load(who.subject);
      if (copy && Object.keys(copy.waiting).length > 0) return true;
      return parts.offered() && Object.keys(before(who.subject)).length > 0;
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
    forget(subject, deleted = false) {
      if (!subject) return;
      gone.add(subject);
      refused.delete(subject);
      removeItem(COPY_PREFIX + subject);
      // Its claim on the device's earlier choice goes with it, and a later
      // account gets nothing - but a sign-out while the server keeps no
      // settings uses nothing up: the choice is still to be sent.
      const c = json<Claim>(CLAIM_KEY);
      // What of the device's values was its waiting change stays no one's.
      if (c) {
        const of = { ...c.of };
        for (const field of FIELDS) if (of[field] === subject) of[field] = '';
        const marked = Object.keys(of).length > 0;
        if (c.to !== subject) {
          if (marked) keepClaim({ ...c, of });
        } else if (deleted || parts.offered()) keepClaim({ to: '', done: true });
        else if (!c.done) {
          if (marked) keepClaim({ to: '', done: false, of });
          else removeItem(CLAIM_KEY);
        }
      }
      changed();
    },
  };
}
