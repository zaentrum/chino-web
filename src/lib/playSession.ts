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
/** How long a beat or a closing waits for its answer. */
export const REQUEST_LIMIT_MS = 10_000;
/** A beat answered with anything else is sent again soon this often, then at
 *  the beat's own pace. */
const BEAT_TRIES = 3;
/** The pause before another opening after a session was lost: it doubles, up
 *  to the longest. */
const REOPEN_MS = 5_000;
const REOPEN_MAX_MS = 60_000;
/** A source is built again for a session that is alive no sooner than this
 *  after the last such build. */
export const REBUILD_GAP_MS = 5_000;
/** How long a resumed tab's reload waits for the session's answer. */
export const RESUME_WAIT_MS = 3_000;

export type PlayKind = 'play' | 'zap';

export interface PlayTitle {
  itemId: string;
  extraId?: string | null;
}

/** What a beat says of the player. */
export interface PlayReport {
  /** 'loading', and everything below `height`, only for a server that says
   *  features.devices (lib/deviceAsks.ts fullReport): an older one refuses
   *  'loading'. */
  state: 'playing' | 'paused' | 'loading';
  positionSec?: number;
  height?: number;
  durationSec?: number;
  rate?: number;
  audio?: string;
  subtitle?: string | null;
  volume?: number;
  muted?: boolean;
  part?: 'intro' | 'recap' | 'credits' | null;
}

/** No two beats for a change closer than this: a volume being dragged sends
 *  at most two a second. */
export const CHANGE_GAP_MS = 500;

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
  | { kind: 'stopped'; by: 'admin' | 'self'; name?: string; here: boolean }
  /** The person moved the title to another device: the player goes, without
   *  a word, and nothing is opened anew. */
  | { kind: 'moved' };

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
  /** The play session this player takes over, as its openings name it. */
  from?: string | null;
}

interface Session {
  id: string;
  pass: string;
  beatMs: number;
  openedAt: number;
}

type Opened =
  /** `from`: the session the server says this one waits to take over. */
  | { kind: 'open'; session: Session; title: string; from: string | null }
  | { kind: 'busy'; maxStreams: number; sessions: PlayingSession[] }
  | { kind: 'missing' }
  /** `unanswered`: no answer in time, or the server failed. `overtaken`: a
   *  newer opening of this device came first. */
  | { kind: 'none'; unanswered?: true; overtaken?: true };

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

/** `run`, with `ms` to answer in: given up after that, and aborted. */
function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const abort = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const limit = setTimeout(() => {
      abort.abort();
      reject(new Error('no answer'));
    }, ms);
    void run(abort.signal)
      .then(resolve, reject)
      .finally(() => clearTimeout(limit));
  });
}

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
  /** A change waiting for its beat, and one that came while a beat was out. */
  private changeTimer: ReturnType<typeof setTimeout> | null = null;
  private changedSince = false;
  private opening: Promise<CheckResult> | null = null;
  private closed = false;
  private handed = false;
  /** Ran out while another tab of this browser holds the device: opened
   *  again only when this player plays. */
  private parked = false;
  /** The opening was overtaken by another tab of this browser: nothing is
   *  asked by itself, only at the viewer's next act here (act). */
  private yielded = false;
  private shortLived = 0;
  /** Beats in a row answered with anything but a beat's word. */
  private failures = 0;
  /** A session was open here: its pass is what the sources are built with. */
  private had = false;
  /** There is a session to get back: one was open here, or the first opening
   *  got no answer from a server known to keep them. */
  private wanted = false;
  /** The pause before the last opening tried again, 0 once a beat was heard,
   *  and when the next one is due. */
  private pauseMs = 0;
  private retryAt = 0;
  private from: string | null;
  private fromAnswered: string | null = null;

  constructor(deps: PlaySessionDeps) {
    this.d = deps;
    this.from = deps.from ?? null;
  }

  /** The open session's id. */
  id(): string | null {
    return this.state.kind === 'open' ? (this.session?.id ?? null) : null;
  }

  /** The session the last opening waits to take over; null where there is
   *  nothing to take over. */
  takes(): string | null {
    return this.fromAnswered;
  }

  /** It has been taken over, or there was nothing to: later openings name
   *  none. */
  tookOver(): void {
    this.from = null;
    this.fromAnswered = null;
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

  /** Whether this player has played in a session. */
  held(): boolean {
    return this.had;
  }

  /** Whether the player rests without a session until it plays again. */
  isParked(): boolean {
    return this.parked;
  }

  private set(state: PlaySessionState): void {
    const before = this.state.kind === 'open' ? this.state.pass : null;
    const after = state.kind === 'open' ? state.pass : null;
    const plays = (s: PlaySessionState) => s.kind === 'open' || s.kind === 'none';
    if (plays(this.state) && plays(state) && before !== after) this.onRenew?.(after);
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
   *  one before was not there to open a session for, or the opening was left
   *  to another tab, this one is asked. */
  setTitle(title: PlayTitle): void {
    const other = titleKey(title) !== titleKey(this.title);
    this.title = title;
    if (other && (this.state.kind === 'missing' || this.yielded) && !this.closed) void this.reopen();
  }

  /** The viewer's own act here - a press of play, a play after a pause. */
  act(): void {
    if (this.yielded && !this.closed) void this.reopen();
  }

  /** Opens a session, a new one where there was one. */
  reopen(): Promise<CheckResult> {
    // A page that is left, or has handed its session on, opens nothing.
    if (this.closed || this.handed) return Promise.resolve('unknown');
    if (this.opening) return this.opening;
    this.parked = false;
    this.yielded = false;
    this.stopTimer();
    this.opening = this.openWithin().then((opened) => {
      this.opening = null;
      const result = this.take(opened);
      if (this.changedSince) {
        this.changedSince = false;
        this.changed();
      }
      return result;
    });
    return this.opening;
  }

  private take(opened: Opened): CheckResult {
    // Left, or stopped while it was opening: not taken.
    if (this.closed || this.state.kind === 'stopped') {
      if (opened.kind === 'open') this.end(opened.session.id);
      return this.closed ? 'unknown' : 'ended';
    }
    if (opened.kind === 'open') {
      this.had = true;
      this.wanted = true;
      this.failures = 0;
      this.session = opened.session;
      this.fromAnswered = opened.from;
      this.told = opened.title;
      this.sentAt = Date.now();
      this.set({ kind: 'open', pass: opened.session.pass });
      this.schedule(opened.session.beatMs);
      return 'renewed';
    }
    if (opened.kind === 'none') {
      if (opened.unanswered && serverKeepsSessions(this.d.local)) this.wanted = true;
      // Overtaken: nothing to show. Asked again as a lost one is - unless
      // another tab of this browser opened last, whose device that would take.
      if (opened.overtaken) {
        this.wanted = true;
        this.yielded = this.anotherTab();
      }
      this.without();
      return 'renewed';
    }
    // The limit, and a title not found, are for opening one: a title that
    // plays goes on, and the opening is tried again.
    if (this.state.kind === 'open' || this.state.kind === 'none') {
      this.without();
      return 'renewed';
    }
    this.session = null;
    this.set(opened);
    return 'ended';
  }

  /** No session: the player plays with its stream token. Where there is one
   *  to get back, it is tried for, with growing pauses. */
  private without(): void {
    this.session = null;
    this.stopTimer();
    this.set({ kind: 'none' });
    if (!this.wanted || this.yielded) return;
    this.pauseMs = this.pauseMs ? Math.min(REOPEN_MAX_MS, this.pauseMs * 2) : REOPEN_MS;
    this.retryAt = Date.now() + this.pauseMs;
    this.timer = setTimeout(() => this.retry(), this.pauseMs);
  }

  private retry(): void {
    if (this.closed || this.parked || this.state.kind !== 'none') return;
    // Not while this player rests and another tab plays (ended).
    if (this.report().state === 'paused' && this.anotherTab()) {
      this.parked = true;
      return;
    }
    void this.reopen();
  }

  /** The opening, given up on after OPEN_LIMIT_MS: a session that opens later
   *  is closed at once. */
  private openWithin(): Promise<Opened> {
    const sent = this.open();
    return new Promise((resolve) => {
      let late = false;
      const limit = setTimeout(() => {
        late = true;
        resolve({ kind: 'none', unanswered: true });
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
      ...(this.from ? { from: this.from } : {}),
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
          from: this.from && typeof j.from === 'string' ? j.from : null,
        };
      }
      if (r.status === 409 && j.error === 'too_many_streams') {
        const sessions = Array.isArray(j.sessions) ? (j.sessions as PlayingSession[]) : [];
        const max = typeof j.maxStreams === 'number' ? j.maxStreams : Math.max(1, sessions.length);
        return { kind: 'busy', maxStreams: max, sessions };
      }
      if (r.status === 404 && j.error === 'title_not_found') return { kind: 'missing' };
      if (r.status === 410 && j.error === 'session_ended' && j.by === 'self') return { kind: 'none', overtaken: true };
      // A 404 without that code is of a server from before the sessions.
      if (r.status === 404 || r.status === 405) keep(this.d.local, KEEPS_SESSIONS_KEY, null);
      return r.status >= 500 ? { kind: 'none', unanswered: true } : { kind: 'none' };
    } catch {
      return { kind: 'none', unanswered: true };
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

  private stopChange(): void {
    if (this.changeTimer !== null) clearTimeout(this.changeTimer);
    this.changeTimer = null;
  }

  /** The player changed something a beat says - a start, a pause, a seek, a
   *  track, the speed, the volume: one goes soon, for the person's other
   *  devices. While beats go unanswered it waits for the next one due. */
  changed(): void {
    if (this.closed || this.handed || this.parked || !this.session || this.failures > 0) return;
    if (this.beating || this.opening) {
      this.changedSince = true;
      return;
    }
    if (this.changeTimer !== null) return;
    this.changeTimer = setTimeout(
      () => {
        this.changeTimer = null;
        void this.beat();
      },
      Math.max(0, this.sentAt + CHANGE_GAP_MS - Date.now()),
    );
  }

  /** A beat, or another opening, where one is due: called on what a throttled
   *  tab still hears - the video's time, the tab seen again, the network
   *  back. */
  tick(): void {
    if (this.closed || this.parked || this.yielded) return;
    const s = this.session;
    if (s) {
      if (Date.now() - this.sentAt >= s.beatMs) void this.beat();
    } else if (this.wanted && !this.opening && Date.now() >= this.retryAt) this.retry();
  }

  /** The player plays again: a session that ran out meanwhile opens anew. */
  resume(): void {
    if (this.parked && !this.closed) void this.reopen();
  }

  /** Asks now whether the session is alive: a request of it was refused. A
   *  parked player opens one only once it plays again. */
  check(): Promise<CheckResult> {
    if (this.parked && !this.closed) {
      return this.report().state !== 'paused' ? this.reopen() : Promise.resolve('unknown');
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
    // A session handed on, or given up, is not kept alive from here.
    if (this.handed) return Promise.resolve('unknown');
    this.beating = this.sendBeat(s).finally(() => {
      this.beating = null;
      if (this.changedSince) {
        this.changedSince = false;
        this.changed();
      }
    });
    return this.beating;
  }

  private async sendBeat(s: Session): Promise<CheckResult> {
    this.stopTimer();
    // This beat says what a change waiting for one would have.
    this.stopChange();
    this.changedSince = false;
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
    let answer: [Response, Record<string, unknown>];
    try {
      answer = await within(REQUEST_LIMIT_MS, async (signal) => {
        const url = `${SESSIONS_URL}/${s.id}/beat`;
        const res = await this.d.fetch(url, { method: 'POST', headers: this.headers(bearer), body, signal });
        return [res, res.status === 410 ? await bodyOf(res) : {}];
      });
    } catch {
      if (this.session === s && !this.closed) this.schedule(BEAT_RETRY_MS);
      return 'unknown';
    }
    const [r, j] = answer;
    if (this.session !== s || this.closed || this.handed) return 'unknown';
    // Another session is being opened over this one: its word no longer
    // counts - but an admin's stop, which stands.
    if (this.opening && !(r.status === 410 && j.by === 'admin')) return this.opening;
    if (r.status === 204) {
      this.told = named;
      this.failures = 0;
      this.pauseMs = 0;
      this.schedule(s.beatMs - (Date.now() - this.sentAt));
      return 'alive';
    }
    if (r.status === 410) return this.ended(s, j, report.state !== 'paused');
    // The server keeps no sessions any more.
    if (r.status === 404) {
      this.without();
      return 'renewed';
    }
    // A wait the server names is kept; any other answer is asked again soon,
    // a few times.
    const wait = retryAfterMs(r.headers.get('Retry-After'));
    this.schedule(wait ?? (++this.failures > BEAT_TRIES ? s.beatMs : BEAT_RETRY_MS));
    return 'unknown';
  }

  /** The person moved the title to another device. */
  moved(): void {
    this.handOff();
    this.session = null;
    this.set({ kind: 'moved' });
  }

  /** The title is given to another device: the server ends this session, and
   *  nothing is asked of it, closed or opened from here. */
  handOff(): void {
    this.handed = true;
    this.wanted = false;
    this.stopTimer();
    this.stopChange();
  }

  private ended(s: Session, j: Record<string, unknown>, playing: boolean): CheckResult | Promise<CheckResult> {
    if (j.moved === true) {
      this.moved();
      return 'ended';
    }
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
      this.without();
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
      const url = `${SESSIONS_URL}/${encodeURIComponent(id)}`;
      const r = await askAgain(
        () => within(REQUEST_LIMIT_MS, (signal) => this.d.fetch(url, { method: 'DELETE', headers: this.headers(bearer), signal })),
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
    const url = `${SESSIONS_URL}/${id}`;
    void within(REQUEST_LIMIT_MS, (signal) =>
      this.d.fetch(url, { method: 'DELETE', headers: this.headers(bearer), keepalive: true, signal }),
    ).catch(() => undefined);
  }

  /** The player leaves: its session is closed, unless it was handed over. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopTimer();
    this.stopChange();
    if (this.session && !this.handed) this.end(this.session.id);
  }

  /** A page the browser kept and shows again: a new session, also where it
   *  was left while one was opening. */
  revive(): void {
    if (!this.closed) return;
    this.closed = false;
    this.handed = false;
    const { kind } = this.state;
    if (kind === 'opening' || (kind === 'open' && this.session) || (kind === 'none' && this.wanted && !this.yielded)) void this.reopen();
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
    this.had = true;
    this.wanted = true;
    this.session = { id: h.id, pass: h.pass, beatMs: h.beatMs || BEAT_MS, openedAt: Date.now() };
    this.told = '';
    this.sentAt = Date.now();
    this.markTab();
    this.set({ kind: 'open', pass: h.pass });
    return true;
  }
}

/**
 * A player's source that is down - a request of it was refused - or is to be
 * built again: `build` is called once the session has an answer for it.
 */
export class DroppedSource {
  private down = false;
  /** Which drop an answer is for: one that came too late is not heard. */
  private turn = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private builtAt = -Infinity;
  private readonly session: { check(): Promise<CheckResult> };
  private readonly build: () => void;

  constructor(session: { check(): Promise<CheckResult> }, build: () => void) {
    this.session = session;
    this.build = build;
  }

  /** The source is down; `checked` is what the session answers for it. */
  drop(checked: Promise<CheckResult>): void {
    this.later();
    this.hear(checked);
  }

  /** To be built again, once the pass is another one: a parked player. */
  later(): void {
    this.stop();
    this.down = true;
  }

  /** The pass is another one, or none. */
  renewed(): void {
    if (this.down) this.now();
  }

  /** Nothing is down: a source was built, or the player left. */
  stop(): void {
    this.turn++;
    this.down = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private hear(checked: Promise<CheckResult>): void {
    const turn = this.turn;
    void checked.then((result) => {
      if (turn !== this.turn) return;
      if (result === 'renewed') this.now();
      // The same pass again: what refused it may refuse it again.
      else if (result === 'alive') {
        this.after(this.builtAt + REBUILD_GAP_MS - Date.now(), () => {
          this.builtAt = Date.now();
          this.now();
        });
      } else if (result === 'unknown') this.after(BEAT_RETRY_MS, () => this.hear(this.session.check()));
    });
  }

  private after(ms: number, then: () => void): void {
    if (ms <= 0) then();
    else this.timer = setTimeout(then, ms);
  }

  private now(): void {
    this.stop();
    this.build();
  }
}
