// A person's own devices (spec/portal/people.md, A person's own devices): what
// the server says of them on the connection, what an ask says, and how old an
// ask may be. No React and no requests: devices.test.ts runs it under node
// --test. The connection itself is lib/deviceConnection.ts, what a browser's
// tabs share of it lib/deviceTabs.ts.

export const CONNECT_URL = '/api/v1/me/devices/connect';
export const answerUrl = (askId: string) => `/api/v1/me/devices/asks/${encodeURIComponent(askId)}`;

/** What this web player can be asked. `volume` only where the browser lets a
 *  page set it (canAsk). */
const CAN = ['play', 'pause', 'seek', 'back', 'forward', 'skip', 'next', 'previous', 'audio', 'subtitles', 'volume', 'stop'];

/** The `can` of this browser: without a volume of its own where a page
 *  cannot set one (an iPhone's and an iPad's browsers). Where the server
 *  moves titles (features.device_moves), `handover`, and `start` where a
 *  title can begin here without a press (lib/maySound.ts). */
export function canAsk(volume: boolean, moves: { start: boolean } | null = null): string[] {
  const can = volume ? [...CAN] : CAN.filter((c) => c !== 'volume');
  if (!moves) return can;
  return [...can, 'handover', ...(moves.start ? ['start'] : [])];
}

/** What a device plays, as another device is told it. */
export interface Playing {
  session?: string | null;
  itemId?: string | null;
  extraId?: string | null;
  title?: string | null;
  code?: string | null;
  state?: string | null;
  positionSec?: number | null;
  /** How old the position was when the server said it. */
  ageMs?: number | null;
  durationSec?: number | null;
  rate?: number | null;
  audio?: string | null;
  subtitle?: string | null;
  volume?: number | null;
  muted?: boolean | null;
  part?: string | null;
  startedAt?: string | null;
}

/** One of the person's other devices. */
export interface Device {
  ref: string;
  name: string;
  kind: string;
  connected: boolean;
  can: string[];
  playing?: Playing | null;
  /** This browser's clock as it was told, for counting the position on. */
  heardAt: number;
}

/** What another device asks of this one (the event `ask`). */
export interface Ask {
  id: string;
  /** The asking device's name; null where it keeps no connection. */
  from: string | null;
  /** The server's time after which the ask no longer holds. */
  until: number | null;
  do: string;
  positionSec?: number;
  part?: string;
  /** null is no subtitles. */
  track?: string | null;
  level?: number;
  muted?: boolean;
  /** `start` and `handover`: the title. */
  itemId?: string;
  extraId?: string;
  /** `start`: how to begin it. A track left out is this device's own choice,
   *  a subtitle of null is none. */
  audio?: string;
  subtitle?: string | null;
  paused?: boolean;
  /** `start`: the play session to take over. */
  session?: string;
}

// ---- text/event-stream -----------------------------------------------------

export type Said = { event: string; data: string } | { comment: string };

/** Reads a `text/event-stream` in whatever pieces it comes. An event is said
 *  at the blank line that ends it: one the connection was cut in is never
 *  said. */
export function eventStream(say: (said: Said) => void): (text: string) => void {
  let rest = '';
  let name = '';
  let data: string[] = [];
  const line = (l: string) => {
    if (l === '') {
      if (data.length) say({ event: name || 'message', data: data.join('\n') });
      name = '';
      data = [];
      return;
    }
    if (l.startsWith(':')) {
      say({ comment: l.slice(1).trim() });
      return;
    }
    const colon = l.indexOf(':');
    const field = colon < 0 ? l : l.slice(0, colon);
    const value = colon < 0 ? '' : l.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') name = value;
    else if (field === 'data') data.push(value);
  };
  return (text) => {
    rest += text;
    for (let at = rest.indexOf('\n'); at >= 0; at = rest.indexOf('\n')) {
      line(rest.slice(0, at).replace(/\r$/, ''));
      rest = rest.slice(at + 1);
    }
  };
}

// ---- what the events say ---------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parsed(data: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(data);
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
}

/** A device as an event names it; null where it has no ref. */
export function deviceOf(v: unknown, heardAt: number): Device | null {
  if (!isObject(v) || typeof v.ref !== 'string' || !v.ref) return null;
  return {
    ref: v.ref,
    name: str(v.name) ?? '',
    kind: str(v.kind) ?? '',
    connected: v.connected !== false,
    can: Array.isArray(v.can) ? v.can.filter((c): c is string => typeof c === 'string') : [],
    playing: isObject(v.playing) ? (v.playing as Playing) : null,
    heardAt,
  };
}

/** `list` with `device` in its place, the last where it is new. */
export function withDevice(list: readonly Device[], device: Device): Device[] {
  const at = list.findIndex((d) => d.ref === device.ref);
  return at < 0 ? [...list, device] : list.map((d, i) => (i === at ? device : d));
}

export function withoutDevice(list: readonly Device[], ref: string): Device[] {
  return list.filter((d) => d.ref !== ref);
}

export function askOf(v: Record<string, unknown> | null): Ask | null {
  if (!v || typeof v.id !== 'string' || !v.id || typeof v.do !== 'string') return null;
  const position = num(v.positionSec);
  const level = num(v.level);
  return {
    id: v.id,
    from: str(v.from) || null,
    until: num(v.until),
    do: v.do,
    ...(position !== null ? { positionSec: position } : {}),
    ...(typeof v.part === 'string' ? { part: v.part } : {}),
    ...(typeof v.track === 'string' || v.track === null ? { track: v.track } : {}),
    ...(level !== null ? { level } : {}),
    ...(typeof v.muted === 'boolean' ? { muted: v.muted } : {}),
    ...(str(v.itemId) ? { itemId: str(v.itemId)! } : {}),
    ...(str(v.extraId) ? { extraId: str(v.extraId)! } : {}),
    ...(str(v.audio) ? { audio: str(v.audio)! } : {}),
    ...(typeof v.subtitle === 'string' || v.subtitle === null ? { subtitle: v.subtitle } : {}),
    ...(typeof v.paused === 'boolean' ? { paused: v.paused } : {}),
    ...(str(v.session) ? { session: str(v.session)! } : {}),
  };
}

// ---- never late ------------------------------------------------------------

/** Two clocks, read together: the wall clock, which may be set, and one that
 *  only goes on. */
export interface Clocks {
  wall: number;
  steady: number;
}

/** A difference between the two this large means the wall clock was set. */
export const CLOCK_SET_MS = 1_000;

/** Whether the wall clock was set between `then` and `now`. */
export function clockSet(then: Clocks, now: Clocks): boolean {
  return Math.abs(now.wall - then.wall - (now.steady - then.steady)) > CLOCK_SET_MS;
}

/** This browser's time until which an ask holds: `sent` is what the clocks
 *  said as the connect request went, `arrived` the server's time as it
 *  arrived. The server's clock counts as further ahead than it is, by the
 *  request's way, so an ask is older than it is, never younger. null where
 *  either is unsaid: such an ask holds for nothing. */
export function holdsUntil(until: number | null, arrived: number | null, sent: Clocks): number | null {
  return until === null || arrived === null ? null : until - (arrived - sent.wall);
}
