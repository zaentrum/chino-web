// One ask out at a time for each device, over the whole page
// (spec/portal/people.md, A person's own devices: "an app sends the next one
// when it has the answer to the one before"): what the bar's button sends and
// what the full controls send, also once they were closed and opened again.
// What has to wait is kept by whoever asked, and is told its turn. No React:
// deviceLane.test.ts runs it under node --test.

export interface Lane {
  /** Whether an ask of the device is out. */
  readonly out: boolean;
  /** When a level was last sent to it. */
  levelAt: number;
  /** This one is out now. The call it returns is made as it is answered. */
  take(): () => void;
  /** `turn` is called as the one that is out is answered, those that have
   *  waited longer first. It takes the lane, or the next one is told. */
  wait(turn: () => void): void;
  /** `turn` waits no more. */
  leave(turn: () => void): void;
}

export function newLane(): Lane {
  const waiting = new Set<() => void>();
  let out = false;
  return {
    get out() {
      return out;
    },
    levelAt: -Infinity,
    take() {
      out = true;
      return () => {
        out = false;
        // One that waits again goes to the end, behind those not told yet.
        for (const turn of [...waiting]) {
          if (out) return;
          if (waiting.delete(turn)) turn();
        }
      };
    },
    wait: (turn) => void waiting.add(turn),
    leave: (turn) => void waiting.delete(turn),
  };
}

const lanes = new Map<string, Lane>();

/** The page's lane of the device `ref`. */
export function laneOf(ref: string): Lane {
  let lane = lanes.get(ref);
  if (!lane) lanes.set(ref, (lane = newLane()));
  return lane;
}
