// A play session (spec/portal/people.md, A play session): one player on one
// device, opened before it asks for a stream, kept alive by a beat, closed as
// the player leaves. chino-api keeps who plays what; the player plays with the
// session's pass in place of the stream token.
//
// The server decides little here that the player may not ignore: only a clear
// refusal (too_many_streams, title_not_found) keeps a title from playing, and
// a session an admin or the person ended. A server from before the sessions, a
// failure or no answer, and the title plays as before there were sessions.
//
// No React: playSession.test.ts runs it under node --test, with a stand-in
// fetch; hooks/usePlaySession.ts ties it to a page.

import { namedHeight } from './qualities.ts';
import { subjectOf } from './streamTokenCache.ts';

export const SESSIONS_URL = '/api/v1/play/sessions';

/** sessionStorage: the session a player hands to the page it goes on to. */
export const HANDOVER_KEY = 'chino:playHandover';
/** localStorage: the tab of this browser that opened a session last. */
export const PLAYING_TAB_KEY = 'chino:playingTab';
/** localStorage: set while the server keeps play sessions. */
export const KEEPS_SESSIONS_KEY = 'chino:playSessions';

/** How long the player waits for an opening before it plays without one. */
export const OPEN_LIMIT_MS = 5_000;
/** When a beat that got no answer is sent again. */
export const BEAT_RETRY_MS = 5_000;
/** A session not told to beat at another pace beats this often. */
export const BEAT_MS = 30_000;
/** A Retry-After longer than this is not waited for. */
export const RETRY_AFTER_MAX_MS = 10_000;
/** How long a handed-over session is taken up. */
export const HANDOVER_MS = 30_000;
/** A session that runs out this soon after it opened counts against opening
 *  another: twice in a row and the player plays without one. */
const SHORT_LIVED_MS = 10_000;

export type PlayKind = 'play' | 'zap';

export interface PlayTitle {
  itemId: string;
  extraId?: string | null;
}

/** What a beat says of the player. */
export interface PlayReport {
  state: 'playing' | 'paused';
  positionSec?: number;
  height?: number;
}

/** The beat's word on the video on show: a player with none rests. */
export function reportOf(
  v: { paused: boolean; ended: boolean; currentTime: number; videoWidth: number; videoHeight: number } | null | undefined,
): PlayReport {
  const at = v ? Math.floor(v.currentTime || 0) : 0;
  const height = v ? namedHeight(v.videoWidth, v.videoHeight) : 0;
  return {
    state: v && !v.paused && !v.ended ? 'playing' : 'paused',
    ...(at > 0 ? { positionSec: at } : {}),
    ...(height > 0 ? { height } : {}),
  };
}

/** A stream that counts against the limit, as the refusal lists it. */
export interface PlayingSession {
  id: string;
  device?: { name?: string; kind?: string };
  title?: string;
  state?: string;
  startedAt?: string;
}

export type PlaySessionState =
  | { kind: 'opening' }
  /** A session is open: `pass` plays. */
  | { kind: 'open'; pass: string }
  /** No session: the player plays with its stream token, as before. */
  | { kind: 'none' }
  /** The title is not there, or the account may not see it. */
  | { kind: 'missing' }
  /** The account plays on as many devices as it may. */
  | { kind: 'busy'; maxStreams: number; sessions: PlayingSession[] }
  /** An admin or the person ended the stream. `here`: another tab of this
   *  browser took it. */
  | { kind: 'stopped'; by: 'admin' | 'self'; name?: string; here: boolean };

/** What a check found: the session is alive; the pass is another one now, or
 *  none; the player may not go on; nothing answered. */
export type CheckResult = 'alive' | 'renewed' | 'ended' | 'unknown';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface PlaySessionDeps {
  kind: PlayKind;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** The account's bearer as it is now. */
  bearer: () => string | undefined;
  /** Whether a write with this bearer may go (auth/tabAccount.ts). */
  mayWrite: (bearer: string) => boolean;
  device: () => { id: string; name: string; kind: string };
  client: string;
  /** This tab, of this browser's tabs. */
  tab: string;
  /** localStorage and sessionStorage, or null where there is none. */
  local: Store | null;
  session: Store | null;
}

interface Session {
  id: string;
  pass: string;
  beatMs: number;
  openedAt: number;
}

type Opened =
  | { kind: 'open'; session: Session; title: string }
  | { kind: 'busy'; maxStreams: number; sessions: PlayingSession[] }
  | { kind: 'missing' }
  | { kind: 'none' };

const titleKey = (t: PlayTitle) => `${t.itemId}/${t.extraId ?? ''}`;

/** `url` with its ?stream= replaced by `pass`; unchanged where it has none.
 *  Nothing else of it changes. */
export function withPass(url: string, pass: string): string {
  return url.replace(/([?&]stream=)[^&#]*/, (_, before: string) => before + encodeURIComponent(pass));
}

/** The wait a Retry-After of whole seconds asks for, in ms; null for none, or
 *  for one too long to wait. */
export function retryAfterMs(header: string | null | undefined): number | null {
  if (!header || !/^\s*\d+\s*$/.test(header)) return null;
  const ms = Number(header) * 1000;
  return ms <= RETRY_AFTER_MAX_MS ? ms : null;
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** A request of a session's pass, asked again after the Retry-After of a 503
 *  (session_unchecked: nothing was played, the session has not ended). */
export async function askAgain(ask: () => Promise<Response>, tries = 3): Promise<Response> {
  for (let n = 1; ; n++) {
    const r = await ask();
    const wait = r.status === 503 ? retryAfterMs(r.headers.get('Retry-After')) : null;
    if (wait === null || n >= tries) return r;
    await pause(wait);
  }
}

/** Whether the server keeps play sessions, as far as this browser has seen. */
export function serverKeepsSessions(local: Store | null): boolean {
  try {
    return local?.getItem(KEEPS_SESSIONS_KEY) === '1';
  } catch {
    return false;
  }
}

/** The code a refusal's body names, read off the XHR of an hls.js error
 *  (data.networkDetails); '' where there is none. */
export function refusalCode(xhr: unknown): string {
  try {
    let body: unknown = (xhr as Partial<XMLHttpRequest> | null | undefined)?.response;
    if (body instanceof ArrayBuffer) body = new TextDecoder().decode(body);
    if (typeof body === 'string') body = JSON.parse(body);
    const code = (body as { error?: unknown } | null | undefined)?.error;
    return typeof code === 'string' ? code : '';
  } catch {
    return '';
  }
}

async function bodyOf(r: Response): Promise<Record<string, unknown>> {
  try {
    const j: unknown = await r.json();
    return j && typeof j === 'object' ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function keep(store: Store | null, key: string, value: string | null): void {
  try {
    if (value === null) store?.removeItem(key);
    else store?.setItem(key, value);
  } catch {
    /* storage off, or full */
  }
}

function kept(store: Store | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export class PlaySession {
  state: PlaySessionState = { kind: 'opening' };
  /** What a beat says of the player; the player that shows sets it. */
  report: () => PlayReport = () => ({ state: 'paused' });
  /** Before the pass becomes another one, or none (null). */
  onRenew: ((next: string | null) => void) | null = null;

  private readonly d: PlaySessionDeps;
  private readonly listeners = new Set<(s: PlaySessionState) => void>();
  private title: PlayTitle = { itemId: '' };
  /** The title the session was last told. */
  private told = '';
  private session: Session | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sentAt = 0;
  private beating: Promise<CheckResult> | null = null;
  private opening: Promise<CheckResult> | null = null;
  private closed = false;
  private handed = false;
  /** Ran out while another tab of this browser holds the device: opened
   *  again only when this player plays. */
  private parked = false;
  private shortLived = 0;

  constructor(deps: PlaySessionDeps) {
    this.d = deps;
  }

  subscribe(listener: (s: PlaySessionState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The session's pass, while one is open. */
  pass(): string | null {
    return this.state.kind === 'open' && this.session ? this.session.pass : null;
  }

  private set(state: PlaySessionState): void {
    const before = this.state.kind === 'open' ? this.state.pass : null;
    const after = state.kind === 'open' ? state.pass : null;
    if (before !== null && before !== after && (state.kind === 'open' || state.kind === 'none')) this.onRenew?.(after);
    this.state = state;
    this.listeners.forEach((l) => l(state));
  }

  /** Opens the player's session, or takes up the one handed to it. */
  async start(title: PlayTitle): Promise<void> {
    this.title = title;
    // A player mounted and unmounted at once (React's StrictMode) opens none.
    await Promise.resolve();
    if (this.closed) return;
    if (this.takeUp()) {
      void this.beat();
      return;
    }
    await this.reopen();
  }

  /** The player goes on to another title: the next beat names it. Where the
   *  one before was not there to open a session for, this one is asked. */
  setTitle(title: PlayTitle): void {
    const other = titleKey(title) !== titleKey(this.title);
    this.title = title;
    if (other && this.state.kind === 'missing' && !this.closed) void this.reopen();
  }

  /** Opens a session, a new one where there was one. */
  reopen(): Promise<CheckResult> {
    if (this.opening) return this.opening;
    this.parked = false;
    this.stopTimer();
    this.opening = this.openWithin().then((opened) => {
      this.opening = null;
      return this.take(opened);
    });
    return this.opening;
  }

  private take(opened: Opened): CheckResult {
    if (this.closed) {
      if (opened.kind === 'open') this.end(opened.session.id);
      return 'unknown';
    }
    if (opened.kind === 'open') {
      this.session = opened.session;
      this.told = opened.title;
      this.sentAt = Date.now();
      this.set({ kind: 'open', pass: opened.session.pass });
      this.schedule(opened.session.beatMs);
      return 'renewed';
    }
    this.session = null;
    if (opened.kind === 'none') {
      this.set({ kind: 'none' });
      return 'renewed';
    }
    this.set(opened);
    return 'ended';
  }

  /** The opening, given up on after OPEN_LIMIT_MS: a session that opens later
   *  is closed at once. */
  private openWithin(): Promise<Opened> {
    const sent = this.open();
    return new Promise((resolve) => {
      let late = false;
      const limit = setTimeout(() => {
        late = true;
        resolve({ kind: 'none' });
      }, OPEN_LIMIT_MS);
      void sent.then((opened) => {
        clearTimeout(limit);
        if (!late) resolve(opened);
        else if (opened.kind === 'open') this.end(opened.session.id);
      });
    });
  }

  private headers(bearer: string): Record<string, string> {
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` };
  }

  private async open(): Promise<Opened> {
    const bearer = this.d.bearer();
    if (!bearer || !this.d.mayWrite(bearer)) return { kind: 'none' };
    const title = this.title;
    const body = JSON.stringify({
      kind: this.d.kind,
      itemId: title.itemId,
      extraId: title.extraId ?? null,
      device: this.d.device(),
      client: this.d.client,
    });
    this.markTab();
    try {
      const r = await askAgain(() => this.d.fetch(SESSIONS_URL, { method: 'POST', headers: this.headers(bearer), body }), 2);
      const j = await bodyOf(r);
      if (r.status === 201 && typeof j.id === 'string' && typeof j.stream === 'string') {
        keep(this.d.local, KEEPS_SESSIONS_KEY, '1');
        const seconds = typeof j.beatSeconds === 'number' && j.beatSeconds > 0 ? j.beatSeconds : BEAT_MS / 1000;
        return {
          kind: 'open',
          session: { id: j.id, pass: j.stream, beatMs: seconds * 1000, openedAt: Date.now() },
          title: titleKey(title),
        };
      }
      if (r.status === 409 && j.error === 'too_many_streams') {
        const sessions = Array.isArray(j.sessions) ? (j.sessions as PlayingSession[]) : [];
        const max = typeof j.maxStreams === 'number' ? j.maxStreams : Math.max(1, sessions.length);
        return { kind: 'busy', maxStreams: max, sessions };
      }
      if (r.status === 404 && j.error === 'title_not_found') return { kind: 'missing' };
      // A 404 without that code is of a server from before the sessions.
      if (r.status === 404 || r.status === 405) keep(this.d.local, KEEPS_SESSIONS_KEY, null);
      return { kind: 'none' };
    } catch {
      return { kind: 'none' };
    }
  }

  private schedule(ms: number): void {
    this.stopTimer();
    this.timer = setTimeout(() => void this.beat(), Math.max(0, ms));
  }

  private stopTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** A beat, where one is due: called on what a throttled tab still hears -
   *  the video's time, the tab seen again, the network back. */
  tick(): void {
    const s = this.session;
    if (s && !this.closed && !this.parked && Date.now() - this.sentAt >= s.beatMs) void this.beat();
  }

  /** The player plays again: a session that ran out meanwhile opens anew. */
  resume(): void {
    if (this.parked && !this.closed) void this.reopen();
  }

  /** Asks now whether the session is alive: a request of it was refused. A
   *  parked player opens one only once it plays again. */
  check(): Promise<CheckResult> {
    if (this.parked && !this.closed) {
      return this.report().state === 'playing' ? this.reopen() : Promise.resolve('unknown');
    }
    return this.beat();
  }

  private beat(): Promise<CheckResult> {
    if (this.opening) return this.opening;
    if (this.beating) return this.beating;
    const s = this.session;
    if (!s || this.closed) {
      return Promise.resolve(this.state.kind === 'none' ? 'alive' : this.state.kind === 'opening' ? 'unknown' : 'ended');
    }
    this.beating = this.sendBeat(s).finally(() => {
      this.beating = null;
    });
    return this.beating;
  }

  private async sendBeat(s: Session): Promise<CheckResult> {
    this.stopTimer();
    this.sentAt = Date.now();
    const bearer = this.d.bearer();
    if (!bearer || !this.d.mayWrite(bearer)) {
      this.schedule(s.beatMs);
      return 'unknown';
    }
    const title = this.title;
    const named = titleKey(title);
    // What the player did as it asked: a refused request may stop it before
    // the answer is in.
    const report = this.report();
    const body = JSON.stringify({
      ...report,
      ...(named === this.told ? {} : { itemId: title.itemId, extraId: title.extraId ?? null }),
    });
    let r: Response;
    try {
      r = await this.d.fetch(`${SESSIONS_URL}/${s.id}/beat`, { method: 'POST', headers: this.headers(bearer), body });
    } catch {
      if (this.session === s && !this.closed) this.schedule(BEAT_RETRY_MS);
      return 'unknown';
    }
    const j = r.status === 410 ? await bodyOf(r) : {};
    if (this.session !== s || this.closed) return 'unknown';
    if (r.status === 204) {
      this.told = named;
      this.schedule(s.beatMs - (Date.now() - this.sentAt));
      return 'alive';
    }
    if (r.status === 410) return this.ended(s, j, report.state === 'playing');
    // The server keeps no sessions any more.
    if (r.status === 404) {
      this.session = null;
      this.set({ kind: 'none' });
      return 'renewed';
    }
    this.schedule(retryAfterMs(r.headers.get('Retry-After')) ?? BEAT_RETRY_MS);
    return 'unknown';
  }

  private ended(s: Session, j: Record<string, unknown>, playing: boolean): CheckResult | Promise<CheckResult> {
    if (j.by === 'admin' || j.by === 'self') {
      this.session = null;
      const name = typeof j.name === 'string' && j.name.trim() ? j.name.trim() : undefined;
      this.set({ kind: 'stopped', by: j.by, name, here: j.by === 'self' && this.anotherTab() });
      return 'ended';
    }
    // Ran out: its beats didn't reach the server. Opened again, without a
    // word - unless this player rests while another tab plays on the device,
    // whose stream an opening here would end.
    if (!playing && this.anotherTab()) {
      this.parked = true;
      return 'unknown';
    }
    this.shortLived = Date.now() - s.openedAt < SHORT_LIVED_MS ? this.shortLived + 1 : 0;
    if (this.shortLived >= 2) {
      this.session = null;
      this.set({ kind: 'none' });
      return 'renewed';
    }
    return this.reopen();
  }

  private markTab(): void {
    keep(this.d.local, PLAYING_TAB_KEY, this.d.tab);
  }

  private anotherTab(): boolean {
    const tab = kept(this.d.local, PLAYING_TAB_KEY);
    return tab !== null && tab !== this.d.tab;
  }

  /** Stops one of the streams that count, and opens this player's session. */
  async stopStream(id: string): Promise<{ ok: true } | { ok: false; status: number | null }> {
    const bearer = this.d.bearer();
    if (!bearer || !this.d.mayWrite(bearer)) return { ok: false, status: null };
    try {
      const r = await askAgain(
        () => this.d.fetch(`${SESSIONS_URL}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: this.headers(bearer) }),
        2,
      );
      if (!r.ok) return { ok: false, status: r.status };
    } catch {
      return { ok: false, status: null };
    }
    await this.reopen();
    return { ok: true };
  }

  private end(id: string): void {
    const bearer = this.d.bearer();
    if (!bearer || !this.d.mayWrite(bearer)) return;
    // keepalive: it leaves as the page goes.
    void this.d
      .fetch(`${SESSIONS_URL}/${id}`, { method: 'DELETE', headers: this.headers(bearer), keepalive: true })
      .catch(() => undefined);
  }

  /** The player leaves: its session is closed, unless it was handed over. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopTimer();
    if (this.session && !this.handed) this.end(this.session.id);
  }

  /** A page the browser kept and shows again: a new session. */
  revive(): void {
    if (!this.closed) return;
    this.closed = false;
    this.handed = false;
    if (this.session && this.state.kind === 'open') void this.reopen();
  }

  /** The player goes on to another page of the same player (the next
   *  episode): the session stays, for that page to take up. */
  handOver(): void {
    const s = this.session;
    const bearer = this.d.bearer();
    const sub = subjectOf(bearer);
    if (!s || !sub || !this.d.session) return;
    try {
      this.d.session.setItem(
        HANDOVER_KEY,
        JSON.stringify({ sub, kind: this.d.kind, id: s.id, pass: s.pass, beatMs: s.beatMs, at: Date.now() }),
      );
      this.handed = true;
    } catch {
      /* it closes with the page, and the next opens its own */
    }
  }

  private takeUp(): boolean {
    const raw = kept(this.d.session, HANDOVER_KEY);
    if (!raw) return false;
    keep(this.d.session, HANDOVER_KEY, null);
    const bearer = this.d.bearer();
    if (!bearer || !this.d.mayWrite(bearer)) return false;
    let h: Partial<{ sub: string; kind: string; id: string; pass: string; beatMs: number; at: number }>;
    try {
      h = JSON.parse(raw) as typeof h;
    } catch {
      return false;
    }
    if (h.kind !== this.d.kind || h.sub !== subjectOf(bearer) || !h.id || !h.pass) return false;
    if (!(Date.now() - (h.at ?? 0) < HANDOVER_MS)) return false;
    this.session = { id: h.id, pass: h.pass, beatMs: h.beatMs || BEAT_MS, openedAt: Date.now() };
    this.told = '';
    this.sentAt = Date.now();
    this.markTab();
    this.set({ kind: 'open', pass: h.pass });
    return true;
  }
}
