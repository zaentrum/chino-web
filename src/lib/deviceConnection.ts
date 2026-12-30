// The connection a device of the person's keeps to the server while it is
// open and signed in (spec/portal/people.md, A person's own devices): a
// text/event-stream asked with a POST, the bearer in its header. `hello`
// brings the whole list, each later event a change of it, what is asked of
// this device, and what GET /api/v1/events sends. It is opened again when it
// ends, soon where it was cut and after longer where the server refused it,
// but not after `: replaced`, which says another window of this installation
// has the place. No React: deviceConnection.test.ts runs it under node
// --test, with a stand-in fetch, on a clock moved by hand.

import {
  CONNECT_URL,
  askOf,
  clockSet,
  deviceOf,
  eventStream,
  holdsUntil,
  parsed,
  type Ask,
  type Clocks,
  type Device,
  type Said,
} from './devices.ts';

/** The server says something every 20 seconds: after this long without a
 *  word the connection is gone. */
export const SILENCE_MS = 45_000;
/** A stream heard from this lately has missed nothing. */
export const QUIET_MS = 25_000;
/** The pauses before one that was cut, or got no answer, is opened again, the
 *  last one from then on. */
export const RETRY_MS = [1_000, 2_000, 4_000, 8_000];
/** A connection that stood this long starts the pauses over. Not each hello:
 *  a server or a proxy that greets and closes at once would be asked every
 *  second without end. */
export const STOOD_MS = 60_000;
/** After an answer that refuses it: what Retry-After says, at most five
 *  minutes, and a minute where it says nothing. */
export const REFUSED_MS = 60_000;
export const LONGEST_REFUSED_MS = 5 * 60_000;

export interface ConnectionEvents {
  hello(ref: string, devices: Device[]): void;
  device(device: Device): void;
  gone(ref: string): void;
  /** An ask that still holds, until this browser's `until`; `read` is what
   *  the clocks said as it was read. */
  ask(ask: Ask, until: number, read: Clocks): void;
  catalog(): void;
  /** The connection was lost, not closed by this device: what was said
   *  meanwhile is not heard. It is opened again by itself. */
  lost(): void;
  /** Another window of this installation has the place: not opened again. */
  replaced(): void;
  /** The server refused it; it is asked again later. */
  refused(): void;
}

export interface ConnectionDeps {
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** The bearer a request may go with now. */
  bearer(): string | undefined;
  /** A new one, after the server refused this: undefined where the sign-in
   *  gives none. */
  renewBearer(): Promise<string | undefined>;
  /** Who connects: device, client, shown, can. */
  body(): unknown;
  clocks(): Clocks;
  random(): number;
  on: ConnectionEvents;
}

export class DeviceConnection {
  private readonly d: ConnectionDeps;
  /** Which connection is the one: what an earlier one says is not heard. */
  private turn = 0;
  private running = false;
  private abort: AbortController | null = null;
  private pause: ReturnType<typeof setTimeout> | null = null;
  private silence: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  /** A bearer was renewed for a 401, and no hello came since. */
  private renewed = false;
  /** When this connection was greeted, on the clock that isn't set. */
  private greetedAt: number | null = null;
  /** When this connection last said anything. */
  private heard: Clocks | null = null;
  /** Waiting out a refusal that a new bearer doesn't lift. */
  private waiting = false;

  constructor(deps: ConnectionDeps) {
    this.d = deps;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.attempt = 0;
    void this.open();
  }

  stop(): void {
    this.running = false;
    this.drop();
  }

  /** Opened anew at once: the network is back, the clock was set, or this
   *  device says something else of itself. What was said meanwhile may not
   *  have been heard, so it counts as lost. Only for a renewed sign-in that
   *  finds the stream open and alive nothing was missed: the app would read
   *  its catalog again every few minutes. */
  renew(signedInAnew = false): void {
    if (!this.running || this.waiting) return;
    if (!(signedInAnew && this.alive())) this.d.on.lost();
    this.drop();
    this.attempt = 0;
    void this.open();
  }

  /** Greeted, and heard from as lately as the server speaks. */
  private alive(): boolean {
    if (this.greetedAt === null || this.heard === null) return false;
    const now = this.d.clocks();
    return now.steady - this.heard.steady <= QUIET_MS && now.wall - this.heard.wall <= QUIET_MS;
  }

  private drop(): void {
    this.turn++;
    this.abort?.abort();
    this.abort = null;
    if (this.pause !== null) clearTimeout(this.pause);
    if (this.silence !== null) clearTimeout(this.silence);
    this.pause = null;
    this.silence = null;
  }

  private again(ms?: number): void {
    this.drop();
    if (!this.running) return;
    if (this.greetedAt !== null && this.d.clocks().steady - this.greetedAt >= STOOD_MS) this.attempt = 0;
    this.greetedAt = null;
    const usual = RETRY_MS[Math.min(this.attempt, RETRY_MS.length - 1)];
    // A refusal's wait is none of these.
    if (ms === undefined) this.attempt++;
    // A little different for each, so a server that stopped is not asked by
    // all at once.
    const wait = ms ?? usual + Math.floor(this.d.random() * usual * 0.25);
    this.pause = setTimeout(() => {
      this.pause = null;
      void this.open();
    }, wait);
  }

  /** The stream is given up where nothing comes for SILENCE_MS. */
  private listen(turn: number): void {
    if (this.silence !== null) clearTimeout(this.silence);
    this.silence = setTimeout(() => {
      if (turn !== this.turn) return;
      this.d.on.lost();
      this.again();
    }, SILENCE_MS);
  }

  private async open(renewed?: string): Promise<void> {
    const turn = ++this.turn;
    this.greetedAt = null;
    this.heard = null;
    this.waiting = false;
    const bearer = renewed ?? this.d.bearer();
    if (!bearer) {
      this.again();
      return;
    }
    const abort = new AbortController();
    this.abort = abort;
    const sent = this.d.clocks();
    this.listen(turn);
    try {
      const res = await this.d.fetch(CONNECT_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(this.d.body()),
        signal: abort.signal,
      });
      if (turn !== this.turn) return;
      if (!res.ok || !res.body) {
        await this.refused(turn, res);
        return;
      }
      await this.read(turn, res.body, sent);
    } catch {
      /* no server, or the stream broke */
    }
    if (turn !== this.turn) return;
    this.d.on.lost();
    this.again();
  }

  private async refused(turn: number, res: Response): Promise<void> {
    const body = parsed(await res.text().catch(() => ''));
    if (turn !== this.turn) return;
    // The account is gone: the app signs it out (lib/deletedAccountWatch.ts).
    if (body?.error === 'account_deleted') {
      this.stop();
      return;
    }
    // A bearer the server no longer takes: a new one, and one try at once.
    if (res.status === 401 && !this.renewed) {
      this.renewed = true;
      const next = await this.d.renewBearer().catch(() => undefined);
      // Opened anew meanwhile, with the renewed sign-in.
      if (turn !== this.turn) return;
      if (next) {
        this.drop();
        void this.open(next);
        return;
      }
    }
    this.d.on.lost();
    this.d.on.refused();
    const after = res.headers.get('Retry-After') ?? '';
    // 0 says nothing: the minute.
    this.again(/^\d+$/.test(after) && Number(after) > 0 ? Math.min(LONGEST_REFUSED_MS, Number(after) * 1000) : REFUSED_MS);
    this.waiting = res.status !== 401;
  }

  private async read(turn: number, stream: ReadableStream<Uint8Array>, sent: Clocks): Promise<void> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let arrived: number | null = null;
    let greeted = false;
    const say = eventStream((said: Said) => {
      if (turn !== this.turn) return;
      if ('comment' in said) {
        if (said.comment === 'replaced') {
          this.stop();
          this.d.on.replaced();
        }
        return;
      }
      const data = parsed(said.data);
      if (said.event === 'catalog') this.d.on.catalog();
      else if (said.event === 'hello') {
        if (!data || typeof data.ref !== 'string' || !Array.isArray(data.devices)) return;
        greeted = true;
        this.greetedAt = this.d.clocks().steady;
        this.renewed = false;
        arrived = typeof data.arrived === 'number' ? data.arrived : null;
        const at = this.d.clocks().wall;
        this.d.on.hello(data.ref, data.devices.map((d) => deviceOf(d, at)).filter((d): d is Device => d !== null));
      } else if (!greeted) {
        return;
      } else if (said.event === 'device') {
        const device = deviceOf(data, this.d.clocks().wall);
        if (device) this.d.on.device(device);
      } else if (said.event === 'gone') {
        if (typeof data?.ref === 'string') this.d.on.gone(data.ref);
      } else if (said.event === 'ask') {
        const ask = askOf(data);
        if (!ask) return;
        const now = this.d.clocks();
        // The clock was set since the request went: how old the ask is can't
        // be told. It is left, and the connection opened anew.
        if (clockSet(sent, now)) {
          this.renew();
          return;
        }
        const until = holdsUntil(ask.until, arrived, sent);
        // Late: neither carried out nor answered.
        if (until === null || now.wall > until) return;
        this.d.on.ask(ask, until, now);
      }
    });
    for (;;) {
      const { done, value } = await reader.read();
      if (done || turn !== this.turn) break;
      this.heard = this.d.clocks();
      this.listen(turn);
      say(decoder.decode(value, { stream: true }));
    }
    if (turn !== this.turn) void reader.cancel().catch(() => undefined);
  }
}
