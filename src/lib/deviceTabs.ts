// The tabs of one browser are one device (spec/portal/people.md, A person's
// own devices): the server gives the place to the connection that came last,
// and says `: replaced` to the one before. So one tab keeps the connection,
// the holder, and tells the others on a channel between them what it hears;
// an ask is done by one tab's player, which answers it itself: the tab that
// opened a play session last, whose title the other devices show, else one
// that plays.
//
// A title another device starts here (`start`) goes to the tab whose player
// opened a play session last while it has a title, else to the tab that was in
// front last, else to the holder; a tab needs no player for it. While it is
// under way, every ask goes to that tab, which answers all but `stop` with
// `not_now`.
//
// - A tab that wants to know (in front, or playing) asks who holds it; where
//   nobody answers, it connects.
// - The holder says so as it leaves (the page goes, or nothing is left to
//   keep it for), and another tab connects at once. One that went without a
//   word answers no more: after two asks unanswered another connects. Asked
//   rather than told on a timer, as a browser slows a hidden tab's timers,
//   but not what it hears.
// - A tab given `: replaced` that hears no holder of its own leaves the place
//   to whoever took it - another browser with this installation's id - until
//   it is looked at anew, or a page is loaded anew. One behind others does not
//   connect.
// - Where two connect at once the server keeps one; the other hears it and
//   follows.
// - While the server refuses the holder, every tab knows it: the catalog then
//   comes from its own route.
// - Every message names its account; another account's is not heard.
//
// No React and no DOM: deviceTabs.test.ts runs it under node --test.

import { clockSet, withDevice, withoutDevice, type Ask, type Clocks, type Device } from './devices.ts';
import type { ConnectionEvents } from './deviceConnection.ts';
import type { OnScreen } from './devicePlayers.ts';

/** How long a tab waits for a holder to speak up before it connects. */
export const WHO_MS = 300;
/** How often a following tab asks whether the holder is there. */
export const PING_MS = 2_000;
/** Asks unanswered after which the holder is taken to be gone. */
const UNANSWERED = 2;
/** How long the holder waits for the tabs that could do an ask. */
export const OFFER_MS = 150;
/** How long it waits for the tab that opened a session last, a tab that may be
 *  slow, before anybody else gets the ask. */
export const MARKED_MS = 1_000;
/** How long after its ask ran out a start is still taken to be under way, for
 *  a `take` that was sent is finished whatever the clock says. */
export const STARTING_SLACK_MS = 15_000;
/** Without a connection this long, the list is no longer true. */
export const LOST_MS = 10_000;
/** A tab behind others with nothing playing lets go after this long. */
export const DORMANT_MS = 60_000;

/** What this browser knows of the person's other devices. */
export interface DeviceState {
  /** This browser among them, as the server names it; null until it said. */
  ref: string | null;
  devices: Device[];
}

export const NO_DEVICES: DeviceState = { ref: null, devices: [] };

/** The answer to an ask: the state after it, or why it could not be. */
export type Answer = { done: true; state?: string; positionSec?: number } | { done: false; reason: string };

export interface Obeyed {
  answer: Answer;
  /** What leaves the page, once the answer is on its way. */
  after?: () => void;
}

/** A player's page on this tab, as it takes asks (lib/devicePlayers.ts). */
export interface ScreenPlayer {
  /** A player with a title, not a page that says why there is none. */
  real: boolean;
  playing(): boolean;
  /** When it last began to play, or came up. */
  since(): number;
  /** Does what is asked, unless it no longer holds (null: no answer). */
  obey(ask: Ask, holds: () => boolean): Promise<Obeyed | null>;
  /** The title on show; null or left out where there is none, or it is being
   *  left. */
  shows?(): OnScreen | null;
}

export interface Channel {
  post(message: unknown): void;
  /** Calls `hear` with every message of another tab; the call that stops it. */
  listen(hear: (message: unknown) => void): () => void;
}

export interface Connection {
  start(): void;
  stop(): void;
  /** `signedInAnew`: only the sign-in was renewed. */
  renew(signedInAnew?: boolean): void;
}

export interface TabsDeps {
  /** null where the browser has no channel: every tab for itself. */
  channel: Channel | null;
  /** Whose devices: the sign-in's subject. */
  account: string;
  /** This tab, of the browser's. */
  tab: string;
  connection(on: ConnectionEvents): Connection;
  player(): ScreenPlayer | null;
  /** Starts a title on this tab, and says how it went; null: read too late,
   *  neither done nor answered. `signal`: a `stop` ends it. */
  start?(ask: Ask, holds: () => boolean, until: number, signal: AbortSignal): Promise<Answer | null>;
  /** This page is just being left: it takes no `start`. */
  leaving?(): boolean;
  /** The tab that opened a play session last, null where none is known. */
  marked(): string | null;
  answer(askId: string, answer: Answer): void;
  clocks(): Clocks;
  random(): number;
  state(state: DeviceState): void;
  catalog(): void;
  /** The server refuses the connection, or has taken it again. */
  refused(is: boolean): void;
}

type Message =
  | { t: 'who' | 'ping' | 'here' | 'claim' | 'catalog' | 'refused' | 'taken' }
  | { t: 'bye'; missed: boolean }
  | { t: 'state'; state: DeviceState }
  | { t: 'offer?'; id: string; start?: boolean }
  | ({ t: 'offer'; id: string } & Offer)
  | { t: 'do'; to: string; ask: Ask; until: number }
  /** A tab's start is over. */
  | { t: 'started'; tab: string };

/** `asking`: waiting for a holder to speak up. `outbid`: the place is taken
 *  by one this tab does not hear. */
export type Role = 'out' | 'asking' | 'follower' | 'holder' | 'outbid';

/** A tab's player, as it offers to do an ask; `marked`: it opened a play
 *  session last. `front`: when the tab was last seen in front. */
type Offer = { tab: string; playing: boolean; real: boolean; since: number; marked: boolean; front: number };

const NOT_NOW: Answer = { done: false, reason: 'not_now' };

export class DeviceTabs {
  role: Role = 'out';
  private readonly d: TabsDeps;
  private readonly conn: Connection;
  private readonly unlisten: () => void;
  private known: DeviceState = NO_DEVICES;
  private visible = false;
  private front = 0;
  /** The holder's: the tab a start is under way on. */
  private starting: { tab: string; until: number } | null = null;
  /** A start under way on this tab. */
  private underway: AbortController | null = null;
  private plays = false;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private claiming: ReturnType<typeof setTimeout> | null = null;
  private pinging: ReturnType<typeof setInterval> | null = null;
  private lostTimer: ReturnType<typeof setTimeout> | null = null;
  private unanswered = 0;
  /** `: replaced` came, and no holder was heard since. */
  private outbidIfSilent = false;
  /** Something may have been said that this browser did not hear. */
  private missed = false;
  private connected = false;
  /** The server refuses this browser's connection. */
  private isRefused = false;
  /** Since when the connection is lost, on the wall's clock. */
  private lostSince: number | null = null;
  /** The page went, keeping what it knew: as of then. */
  private goneAt: number | null = null;
  /** When what is known stops being true, unless a hello comes. */
  private staleAt: number | null = null;
  private ended = false;
  private routing: Promise<unknown> = Promise.resolve();
  private doing: Promise<unknown> = Promise.resolve();
  private readonly offers = new Map<string, Offer[]>();
  /** Told of each offer while the marked tab's is waited for. */
  private offered: (() => void) | null = null;

  constructor(deps: TabsDeps) {
    this.d = deps;
    this.conn = deps.connection({
      hello: (ref, devices) => this.hello(ref, devices),
      device: (device) => this.tell({ ...this.known, devices: withDevice(this.known.devices, device) }),
      gone: (ref) => this.tell({ ...this.known, devices: withoutDevice(this.known.devices, ref) }),
      ask: (ask, until) => {
        this.routing = this.routing.then(() => this.route(ask, until)).catch(() => undefined);
      },
      catalog: () => {
        this.post({ t: 'catalog' });
        this.d.catalog();
      },
      lost: () => {
        this.missed = true;
        this.lostSince ??= deps.clocks().wall;
        this.forgetLater();
      },
      replaced: () => {
        this.role = 'follower';
        this.outbidIfSilent = true;
        this.follow();
      },
      refused: () => {
        this.post({ t: 'refused' });
        this.refusal(true);
      },
    });
    this.unlisten = deps.channel?.listen((m) => this.hear(m)) ?? (() => {});
  }

  state(): DeviceState {
    return this.known;
  }

  /** The tab is in front, or behind others. */
  seen(visible: boolean): void {
    const came = visible && !this.visible;
    this.visible = visible;
    if (visible) this.front = this.d.clocks().wall;
    // Looked at anew, a tab that left the place to another takes it up.
    if (came && (this.role === 'outbid' || (this.role === 'follower' && this.outbidIfSilent))) {
      this.stopTimers();
      this.outbidIfSilent = false;
      this.role = 'out';
    }
    this.weigh();
  }

  /** A title plays on this tab, or no longer. */
  playing(plays: boolean): void {
    this.plays = plays;
    this.weigh();
  }

  /** The connection is opened anew: the network is back, this device says
   *  something else of itself, or the sign-in was renewed. */
  renew(signedInAnew = false): void {
    if (this.role === 'holder') this.conn.renew(signedInAnew);
  }

  /** The page goes: the others are told, and one of them connects. Nothing
   *  changes on the page that goes: it is drawn, or kept, as it was. */
  leave(): void {
    // A start under way goes with its page: the holder sends the asks to the
    // tab that plays again.
    if (this.underway) this.post({ t: 'started', tab: this.d.tab });
    if (this.idle !== null) clearTimeout(this.idle);
    this.idle = null;
    this.visible = false;
    this.plays = false;
    this.goneAt = this.lostSince ?? this.d.clocks().wall;
    this.rest(true);
  }

  /** A page the browser kept is shown again: it shows what it knew where that
   *  is at most LOST_MS old, else nothing until a hello. */
  back(): void {
    if (this.goneAt === null) return;
    this.staleAt = this.goneAt + LOST_MS;
    this.goneAt = null;
    if (this.d.clocks().wall > this.staleAt) this.tell(NO_DEVICES, false);
    // Where the tab was seen first, its wait is already on: it ends with this.
    if (this.lostTimer === null) return;
    clearTimeout(this.lostTimer);
    this.lostTimer = null;
    this.forgetLater();
  }

  /** For good: the account left, or the app. */
  end(): void {
    if (this.ended) return;
    this.underway?.abort();
    this.leave();
    this.refusal(false);
    this.tell(NO_DEVICES, false);
    this.ended = true;
    this.unlisten();
  }

  // ---- whether to hold, follow or rest ---------------------------------

  private weigh(): void {
    if (this.ended) return;
    if (this.visible || this.plays) {
      if (this.idle !== null) clearTimeout(this.idle);
      this.idle = null;
      this.want();
    } else if (this.role !== 'out' && this.idle === null) {
      this.idle = setTimeout(() => {
        this.idle = null;
        this.rest();
      }, DORMANT_MS);
    }
  }

  private want(): void {
    if (this.role !== 'out') return;
    if (!this.d.channel) {
      this.claim();
      return;
    }
    this.role = 'asking';
    this.post({ t: 'who' });
    this.claimIn(WHO_MS + this.d.random() * 100);
  }

  /** `asItStands`: the page goes, and what it shows is left. */
  private rest(asItStands = false): void {
    if (this.role === 'holder') {
      this.post({ t: 'bye', missed: this.missed });
      this.conn.stop();
    }
    this.stopTimers();
    this.role = 'out';
    if (asItStands) return;
    this.refusal(false);
    // Not kept up from here on: a tab in front again asks anew.
    this.tell(NO_DEVICES, false);
  }

  private claimIn(ms: number): void {
    if (this.claiming !== null) clearTimeout(this.claiming);
    this.claiming = setTimeout(() => this.claim(), ms);
  }

  private claim(): void {
    this.stopTimers();
    this.role = 'holder';
    this.outbidIfSilent = false;
    // Back after letting go, with no holder to have heard anything meanwhile.
    if (this.connected) this.missed = true;
    this.connected = false;
    this.lostSince = null;
    this.post({ t: 'claim' });
    this.conn.start();
    // What was known holds only so long without a hello.
    this.forgetLater();
  }

  private follow(): void {
    if (this.claiming !== null) clearTimeout(this.claiming);
    this.claiming = null;
    if (this.lostTimer !== null) clearTimeout(this.lostTimer);
    this.lostTimer = null;
    this.unanswered = 0;
    // What a page shown again knew runs out all the same, until the holder
    // says what is so: one without a connection says only that it is there.
    if (this.staleAt !== null) this.forgetLater();
    if (this.pinging !== null) return;
    this.pinging = setInterval(() => {
      if (this.unanswered < UNANSWERED) {
        this.unanswered++;
        this.post({ t: 'ping' });
        return;
      }
      if (this.outbidIfSilent) {
        this.stopTimers();
        this.role = 'outbid';
        this.tell(NO_DEVICES, false);
        return;
      }
      // It went without a word.
      this.missed = true;
      this.claim();
    }, PING_MS);
  }

  private stopTimers(): void {
    if (this.claiming !== null) clearTimeout(this.claiming);
    if (this.pinging !== null) clearInterval(this.pinging);
    if (this.lostTimer !== null) clearTimeout(this.lostTimer);
    this.claiming = null;
    this.pinging = null;
    this.lostTimer = null;
  }

  private refusal(is: boolean): void {
    if (is === this.isRefused) return;
    this.isRefused = is;
    this.d.refused(is);
  }

  // ---- what is known ----------------------------------------------------

  private hello(ref: string, devices: Device[]): void {
    if (this.lostTimer !== null) clearTimeout(this.lostTimer);
    this.lostTimer = null;
    this.lostSince = null;
    this.staleAt = null;
    this.connected = true;
    if (this.isRefused) this.post({ t: 'taken' });
    this.refusal(false);
    this.tell({ ref, devices });
    if (this.missed) {
      this.missed = false;
      this.post({ t: 'catalog' });
      this.d.catalog();
    }
  }

  private forgetLater(): void {
    if (this.lostTimer !== null) return;
    // A page shown again keeps what it knew no longer than it was true for.
    const left = this.staleAt === null ? LOST_MS : Math.max(0, this.staleAt - this.d.clocks().wall);
    this.lostTimer = setTimeout(() => {
      this.lostTimer = null;
      this.staleAt = null;
      this.tell(NO_DEVICES);
    }, left);
  }

  private tell(state: DeviceState, share = true): void {
    if (state === this.known) return;
    this.known = state;
    if (share && this.role === 'holder') this.post({ t: 'state', state });
    this.d.state(state);
  }

  // ---- the other tabs ---------------------------------------------------

  private post(message: Message): void {
    this.d.channel?.post({ ...message, account: this.d.account });
  }

  private hear(raw: unknown): void {
    if (this.ended) return;
    const m = raw as (Message & { account?: string }) | null;
    if (!m || m.account !== this.d.account) return;
    switch (m.t) {
      case 'who':
        if (this.role !== 'holder') return;
        if (this.known.ref) this.post({ t: 'state', state: this.known });
        else this.post({ t: 'here' });
        if (this.isRefused) this.post({ t: 'refused' });
        return;
      case 'ping':
        if (this.role === 'holder') this.post({ t: 'here' });
        return;
      case 'here':
      case 'claim':
      case 'state':
        if (this.role !== 'asking' && this.role !== 'follower') return;
        if (m.t === 'state') {
          // The holder's word: what a page shown again knew runs out no more.
          this.staleAt = null;
          if (this.lostTimer !== null) clearTimeout(this.lostTimer);
          this.lostTimer = null;
          this.tell(m.state, false);
        }
        this.unanswered = 0;
        this.outbidIfSilent = false;
        if (this.role === 'asking' || this.claiming !== null) {
          this.role = 'follower';
          this.follow();
        }
        return;
      case 'bye':
        if (this.role !== 'asking' && this.role !== 'follower') return;
        this.missed ||= m.missed;
        this.outbidIfSilent = false;
        // The tab that plays first, then the one in front.
        this.claimIn(this.plays ? 0 : this.visible ? 30 + this.d.random() * 50 : 100 + this.d.random() * 200);
        return;
      case 'catalog':
        if (this.role !== 'holder') this.d.catalog();
        return;
      case 'refused':
      case 'taken':
        if (this.role !== 'holder') this.refusal(m.t === 'refused');
        return;
      case 'offer?': {
        const p = this.d.player();
        if (p || m.start) this.post({ t: 'offer', id: m.id, ...this.offerOf(p) });
        return;
      }
      case 'started':
        if (this.starting?.tab === m.tab) this.starting = null;
        return;
      case 'offer':
        this.offers.get(m.id)?.push(m);
        this.offered?.();
        return;
      case 'do':
        if (m.to === this.d.tab) this.obey(m.ask, m.until);
        return;
    }
  }

  // ---- asks -------------------------------------------------------------

  private offerOf(p: ScreenPlayer | null): Offer {
    return {
      tab: this.d.tab,
      playing: p?.playing() ?? false,
      real: p?.real ?? false,
      since: p?.since() ?? 0,
      marked: this.d.marked() === this.d.tab,
      front: this.front,
    };
  }

  /** The holder's. A browser has one play session, that of the tab that opened
   *  one last, and its title is the one the other devices show: the ask goes to
   *  that tab while it has a player with a title. Without one, to the tab that
   *  plays, else to one that has a player. */
  private async route(ask: Ask, until: number): Promise<void> {
    if (this.starting && this.d.clocks().wall <= this.starting.until) {
      this.pass(this.starting.tab, ask, until);
      return;
    }
    this.starting = null;
    const start = ask.do === 'start';
    const own = this.d.player();
    const mark = this.d.marked();
    const elsewhere = mark !== null && mark !== this.d.tab;
    if (!this.d.channel || (own?.real && mark === this.d.tab) || (!start && own?.playing() && !elsewhere)) {
      this.pass(this.d.tab, ask, until);
      return;
    }
    const offers: Offer[] = own || start ? [this.offerOf(own)] : [];
    const theirs = () => offers.find((o) => o.marked || o.tab === mark);
    this.offers.set(ask.id, offers);
    this.post({ t: 'offer?', id: ask.id, ...(start ? { start } : {}) });
    await new Promise((done) => setTimeout(done, OFFER_MS));
    if (elsewhere && !theirs()) {
      await new Promise<void>((done) => {
        const enough = setTimeout(done, MARKED_MS - OFFER_MS);
        this.offered = () => {
          if (!theirs()) return;
          clearTimeout(enough);
          done();
        };
      });
      this.offered = null;
    }
    this.offers.delete(ask.id);
    // A page that says why it has no player does not come before a player.
    const best = offers.find((o) => o.real && (o.marked || o.tab === mark)) ?? [...offers].sort(
      start
        ? // The holder where no tab was in front: it is first, and the sort keeps it.
          (a, b) => b.front - a.front
        : (a, b) => Number(b.playing) - Number(a.playing) || Number(b.real) - Number(a.real) || b.since - a.since,
    )[0];
    // No player anywhere: this tab says so.
    this.pass(best?.tab ?? this.d.tab, ask, until);
  }

  /** To the tab that is to do it. */
  private pass(tab: string, ask: Ask, until: number): void {
    if (ask.do === 'start') this.starting ??= { tab, until: until + STARTING_SLACK_MS };
    if (tab === this.d.tab) this.obey(ask, until);
    else this.post({ t: 'do', to: tab, ask, until });
  }

  /** A start on this tab is over, or was never begun. */
  private startOver(): void {
    if (this.starting?.tab === this.d.tab) this.starting = null;
    this.post({ t: 'started', tab: this.d.tab });
  }

  /** Off the chain of asks, so that a `stop` is heard meanwhile. */
  private async startHere(ask: Ask, holds: () => boolean, until: number): Promise<void> {
    const abort = new AbortController();
    this.underway = abort;
    let answer: Answer | null = NOT_NOW;
    try {
      if (this.d.start && !this.d.leaving?.()) answer = await this.d.start(ask, holds, until, abort.signal);
    } catch {
      answer = { done: false, reason: 'cannot_play' };
    }
    this.underway = null;
    this.startOver();
    if (answer && !this.ended) this.d.answer(ask.id, answer);
  }

  /** One after the other; an answer does not hold up the next. */
  private obey(ask: Ask, until: number): void {
    const read = this.d.clocks();
    const holds = () => {
      const now = this.d.clocks();
      return now.wall <= until && !clockSet(read, now);
    };
    this.doing = this.doing.then(async () => {
      // Measured again right before it is done.
      if (this.ended || !holds()) {
        if (ask.do === 'start' && !this.underway) this.startOver();
        return;
      }
      if (this.underway) {
        if (ask.do === 'stop') this.underway.abort();
        this.d.answer(ask.id, ask.do === 'stop' ? { done: true } : NOT_NOW);
        return;
      }
      if (ask.do === 'start') {
        void this.startHere(ask, holds, until);
        return;
      }
      const player = this.d.player();
      let obeyed: Obeyed | null;
      try {
        obeyed = player ? await player.obey(ask, holds) : { answer: { done: false, reason: 'not_now' } };
      } catch {
        obeyed = { answer: { done: false, reason: 'cannot_play' } };
      }
      if (!obeyed || this.ended) return;
      this.d.answer(ask.id, obeyed.answer);
      obeyed.after?.();
    });
  }
}
