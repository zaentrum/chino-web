// What the full controls ask of another of the person's devices, and in what
// order (spec/chino/casting.md 14.7.4, 14.7.11; spec/portal/people.md, A
// person's own devices: "an app sends the next one when it has the answer to
// the one before"). No React and no requests: deviceRemote.test.ts runs it
// under node --test.
//
// What waits, and what goes first:
// - stop, next and previous drop all that waits but the sound, and go out next;
// - play or pause, and mute, go out next, before what waits;
// - the sound is one thing, the level and a mute pressed after it, in that
//   order; a new level takes the place of both;
// - a drag's place and skip drop the steps and the place that wait, and go
//   behind what is left;
// - everything else keeps its order.
// What waits goes as soon as a word of the device is done with it.

import type { AskOutcome } from './deviceBar.ts';
import type { Lane } from './deviceLane.ts';
import type { AskAct } from './deviceSend.ts';

export type { AskAct };

export interface AskBody {
  do: AskAct;
  positionSec?: number;
  part?: string;
  /** null is no subtitles. */
  track?: string | null;
  level?: number;
  muted?: boolean;
}

export interface Reply {
  outcome: AskOutcome;
  /** Where the device says it is after it, where it did it. */
  positionSec?: number;
  state?: string;
  /** When the device had last been heard of as the ask was sent: newer word of
   *  it takes a banner away. */
  heardAt?: number;
}

/** What was pressed: each shows its own loader. */
export type Control =
  | 'toggle'
  | 'back'
  | 'forward'
  | 'previous'
  | 'next'
  | 'stop'
  | 'skip'
  | 'mute'
  | 'audio'
  | 'subtitles'
  | 'seek'
  | 'volume';

/** Presses on back and forward that wait their turn, at most. */
export const STEPS_WAITING = 10;
/** The level goes out no more often than this while it is dragged: two a
 *  second at most. */
export const VOLUME_MS = 500;

export interface Pressed {
  control: Control;
  ask: AskBody;
  /** The title the press was made of, for an ask that means only that one:
   *  where the device plays another, it isn't sent. */
  itemId?: string;
  /** Asked once more in its place where it is refused with cannot_play, unless
   *  by then the press holds no longer. */
  twin?: AskBody;
}

/** What the device last said, as far as what waits depends on it. */
export interface Heard {
  /** The title it plays, an extra being one of its own. */
  title: string | undefined;
  state: string | null | undefined;
  muted: boolean;
  /** Whether it can be asked at all. */
  connected: boolean;
}

export interface RemoteDeps {
  send(ask: AskBody): Promise<Reply>;
  device(): Heard;
  /** `hear` at every word of the device, as it comes; returns the call that
   *  stops it. */
  listen(hear: () => void): () => void;
  /** One ask of the device is out at a time, on the whole page. */
  lane: Lane;
  now(): number;
  after(ms: number, run: () => void): () => void;
  /** An answer came, of what was pressed. */
  answered(pressed: Pressed, reply: Reply): void;
  /** What waits or is out has changed. */
  changed(): void;
}

/** What takes the device away from the title it plays. */
export const leaves = (control: Control): boolean => control === 'stop' || control === 'next' || control === 'previous';
const isStep = (p: Pressed) => p.control === 'back' || p.control === 'forward';
const isSound = (p: Pressed) => p.control === 'volume' || p.control === 'mute';

/** Whether the device says that what was pressed is so already. A mute behind a
 *  level (`level`) is judged once the level has been answered. */
function soAlready({ control, ask }: Pressed, said: Heard, level: boolean): boolean {
  if (control === 'toggle') return said.state === (ask.do === 'play' ? 'playing' : 'paused');
  return control === 'mute' && !level && ask.muted === said.muted;
}

export class Remote {
  private waiting: Pressed[] = [];
  private out: Pressed | null = null;
  /** The twin of the ask that is out, for as long as its press holds. */
  private twin: Pressed | undefined;
  private stopTimer: (() => void) | null = null;
  private unlisten: (() => void) | null = null;
  private readonly deps: RemoteDeps;

  constructor(deps: RemoteDeps) {
    this.deps = deps;
  }

  /** Whether this control's ask is out or waits: its loader shows. */
  busy(control: Control): boolean {
    return this.out?.control === control || this.waiting.some((p) => p.control === control);
  }

  /** The ask of this control, the newest of them: the one that waits, else
   *  the one that is out. */
  asked(control: Control): AskBody | null {
    for (let i = this.waiting.length - 1; i >= 0; i--) if (this.waiting[i].control === control) return this.waiting[i].ask;
    return this.out?.control === control ? this.out.ask : null;
  }

  get idle(): boolean {
    return !this.out && this.waiting.length === 0;
  }

  /**
   * A press. Back and forward wait their turn, ten at most; a drag's place and
   * a level replace the one that waits; any other control does nothing again
   * until it is answered. false where the press is dropped.
   */
  press(pressed: Pressed): boolean {
    const { control } = pressed;
    if (isStep(pressed)) {
      if (this.waiting.filter(isStep).length >= STEPS_WAITING) return false;
      this.waiting.push(pressed);
    } else if (control === 'volume') {
      const at = this.waiting.findIndex(isSound);
      this.waiting = this.waiting.filter((p) => !isSound(p));
      this.waiting.splice(at < 0 ? this.waiting.length : at, 0, pressed);
    } else if (control !== 'seek' && this.busy(control)) {
      return false;
    } else if (leaves(control)) {
      this.waiting = [pressed, ...this.waiting.filter(isSound)];
      this.twin = undefined;
    } else if (control === 'toggle') {
      this.waiting.unshift(pressed);
    } else if (control === 'mute') {
      // Behind the level it was pressed after, which goes with it.
      const level = this.waiting.filter((p) => p.control === 'volume');
      this.waiting = [...level, pressed, ...this.waiting.filter((p) => p.control !== 'volume')];
    } else {
      if (control === 'seek' || control === 'skip') this.waiting = this.waiting.filter((p) => !isStep(p) && p.control !== 'seek');
      this.waiting.push(pressed);
    }
    this.look();
    this.deps.changed();
    return true;
  }

  /** Nothing that waits is sent: the device is gone, or must not be asked. */
  drop(): void {
    this.keep(() => false);
  }

  /** The person closed the controls: what waits is left, the sound they set
   *  still goes out. */
  close(): void {
    this.keep(isSound);
  }

  private keep(which: (p: Pressed) => boolean): void {
    const before = this.waiting.length;
    this.twin = undefined;
    this.waiting = this.waiting.filter(which);
    if (!this.waiting.some((p) => p.control === 'volume')) this.wake();
    if (!this.waiting.length) this.deps.lane.leave(this.turn);
    this.watch();
    if (this.waiting.length !== before) this.deps.changed();
  }

  private wake(): void {
    this.stopTimer?.();
    this.stopTimer = null;
  }

  /** The device is listened to while something waits for it. */
  private watch(): void {
    if (this.waiting.length || this.twin) this.unlisten ??= this.deps.listen(this.turn);
    else {
      this.unlisten?.();
      this.unlisten = null;
    }
  }

  private look(): void {
    this.pump();
    this.watch();
  }

  /** A word of the device, the turn on the lane or the level's time: what
   *  waits is looked at. */
  private readonly turn = (): void => {
    const before = this.waiting.length;
    this.look();
    if (this.waiting.length !== before) this.deps.changed();
  };

  /** Drops what the device's last word has done with. */
  private prune(): void {
    if (!this.waiting.length && !this.twin) return;
    const said = this.deps.device();
    const holds = (p: Pressed) => said.connected && (p.itemId === undefined || p.itemId === said.title);
    if (this.twin && !holds(this.twin)) this.twin = undefined;
    const level = this.out?.control === 'volume' || this.waiting.some((p) => p.control === 'volume');
    this.waiting = this.waiting.filter((p) => holds(p) && !soAlready(p, said, level));
  }

  private pump(): void {
    const { lane } = this.deps;
    this.prune();
    if (!this.waiting.length) {
      this.wake();
      return lane.leave(this.turn);
    }
    // An ask of the device is out, this one's own or another's.
    if (lane.out) return lane.wait(this.turn);
    // No wait where a mute is behind the level, or the clock was set back.
    const since = this.deps.now() - lane.levelAt;
    const wait = since < 0 || this.waiting.some((p) => p.control === 'mute') ? 0 : VOLUME_MS - since;
    const at = this.waiting.findIndex((p) => p.control !== 'volume' || wait <= 0);
    if (at < 0) {
      // Only a level that is too soon: it goes when its time has come.
      this.stopTimer ??= this.deps.after(wait, () => {
        this.stopTimer = null;
        this.turn();
      });
      return;
    }
    const [pressed] = this.waiting.splice(at, 1);
    this.out = pressed;
    this.twin = pressed.twin && { control: pressed.control, ask: pressed.twin, itemId: pressed.itemId };
    if (pressed.control === 'volume') {
      lane.levelAt = this.deps.now();
      this.wake();
    }
    const release = lane.take();
    // What still waits keeps its place on the lane.
    if (this.waiting.length) lane.wait(this.turn);
    void this.deps
      .send(pressed.ask)
      .catch((): Reply => ({ outcome: 'no_answer' }))
      .then((reply) => this.answer(pressed, reply, release));
  }

  private answer(pressed: Pressed, reply: Reply, release: () => void): void {
    this.out = null;
    // A device that doesn't answer is asked nothing that waited, so that
    // nothing happens there later; a refusal ends the steps that waited. The
    // sound goes out all the same.
    if (reply.outcome === 'no_answer') this.waiting = this.waiting.filter(isSound);
    else if (reply.outcome !== 'done') this.waiting = this.waiting.filter((p) => !isStep(p));
    const twin = reply.outcome === 'cannot_play' ? this.twin : undefined;
    this.twin = undefined;
    if (twin) {
      // Behind what was pressed since to go first, before the rest.
      const at = this.waiting.findIndex((p) => p.control !== 'toggle' && !isSound(p));
      this.waiting.splice(at < 0 ? this.waiting.length : at, 0, twin);
    } else this.deps.answered(pressed, reply);
    release();
    this.look();
    this.deps.changed();
  }
}
