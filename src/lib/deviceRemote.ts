// What the full controls ask of another of the person's devices, and in what
// order (spec/chino/casting.md 14.7.4, 14.7.11; spec/portal/people.md, A
// person's own devices: "an app sends the next one when it has the answer to
// the one before"). No React and no requests: deviceRemote.test.ts runs it
// under node --test.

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
   *  where the device plays another as its turn comes, it isn't sent. */
  itemId?: string;
  /** Asked once more in its place where it is refused with cannot_play. */
  twin?: AskBody;
}

export interface RemoteDeps {
  send(ask: AskBody): Promise<Reply>;
  /** What the device plays now. */
  itemId(): string | null | undefined;
  /** One ask of the device is out at a time, on the whole page. */
  lane: Lane;
  now(): number;
  after(ms: number, run: () => void): () => void;
  /** An answer came, of what was pressed. */
  answered(pressed: Pressed, reply: Reply): void;
  /** What waits or is out has changed. */
  changed(): void;
}

const isStep = (p: Pressed) => p.control === 'back' || p.control === 'forward';

export class Remote {
  private waiting: Pressed[] = [];
  private out: Pressed | null = null;
  private stopTimer: (() => void) | null = null;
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
    if (isStep(pressed)) {
      if (this.waiting.filter(isStep).length >= STEPS_WAITING) return false;
      this.waiting.push(pressed);
    } else if (pressed.control === 'seek' || pressed.control === 'volume') {
      const at = this.waiting.findIndex((p) => p.control === pressed.control);
      if (at < 0) this.waiting.push(pressed);
      else this.waiting[at] = pressed;
    } else {
      if (this.busy(pressed.control)) return false;
      this.waiting.push(pressed);
    }
    this.pump();
    this.deps.changed();
    return true;
  }

  /** Nothing that waits is sent: the device is gone, or must not be asked. */
  drop(): void {
    this.keep(() => false);
  }

  /** The person closed the controls: what waits is left, the level they set
   *  still goes out. */
  close(): void {
    this.keep((p) => p.control === 'volume');
  }

  private keep(which: (p: Pressed) => boolean): void {
    const before = this.waiting.length;
    this.waiting = this.waiting.filter(which);
    if (!this.waiting.some((p) => p.control === 'volume')) this.wake();
    if (!this.waiting.length) this.deps.lane.leave(this.turn);
    if (this.waiting.length !== before) this.deps.changed();
  }

  private wake(): void {
    this.stopTimer?.();
    this.stopTimer = null;
  }

  /** Its turn on the lane, or the level's time: it looks at what waits. */
  private readonly turn = (): void => {
    const before = this.waiting.length;
    this.pump();
    if (this.waiting.length !== before) this.deps.changed();
  };

  private pump(): void {
    const { lane } = this.deps;
    const playing = this.deps.itemId();
    this.waiting = this.waiting.filter((p) => p.itemId === undefined || p.itemId === playing);
    if (!this.waiting.length) return lane.leave(this.turn);
    // An ask of the device is out, this one's own or another's.
    if (lane.out) return lane.wait(this.turn);
    // A clock that was set back holds no level up.
    const since = this.deps.now() - lane.levelAt;
    const wait = since < 0 ? 0 : VOLUME_MS - since;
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
    // level last set goes out all the same.
    if (reply.outcome === 'no_answer') this.waiting = this.waiting.filter((p) => p.control === 'volume');
    else if (reply.outcome !== 'done') this.waiting = this.waiting.filter((p) => !isStep(p));
    const twin = reply.outcome === 'cannot_play' ? pressed.twin : undefined;
    if (twin) this.waiting.unshift({ control: pressed.control, ask: twin, itemId: pressed.itemId });
    else this.deps.answered(pressed, reply);
    release();
    this.pump();
    this.deps.changed();
  }
}
