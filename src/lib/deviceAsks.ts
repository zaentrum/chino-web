// What the web's player does of another device's asks, and what its beat says
// of it for the others (spec/portal/people.md, A person's own devices). An ask
// is done by the same controls as the player's own buttons, and answered with
// the state after it, or with why it could not be. No React and no DOM:
// deviceAsks.test.ts runs it under node --test.

import type { Ask } from './devices.ts';
import type { Obeyed } from './deviceTabs.ts';
import type { PlayReport } from './playSession.ts';
import { senderName } from './deviceWords.ts';

export type PlayerStateName = 'playing' | 'paused' | 'loading';

/** A part a press can skip. */
export type Part = 'intro' | 'recap' | 'credits';

/** The player as an ask works it: each the same as a control of its own. */
export interface AskedControls {
  /** Something lies over the player. */
  covered(): boolean;
  /** Why nothing but `stop` can be done just now: no video yet, or the
   *  player gave up; null where it can. */
  stuck(): 'not_now' | 'title_not_found' | null;
  state(): PlayerStateName;
  /** The title played to its end. */
  ended(): boolean;
  /** Seconds into the title, and its length; 0 where not known yet. */
  position(): number;
  duration(): number;
  /** As the play button does it: 'refused' where the browser starts nothing
   *  without a click on the page. */
  play(): Promise<'started' | 'refused'>;
  pause(): void;
  seek(seconds: number): void;
  /** The part on screen that can be skipped. */
  part(): Part | null;
  skip(part: Part): void;
  /** Opens the episode before or after, with who asked for it; null where
   *  there is none. */
  neighbour(to: 'next' | 'previous', sender: string): (() => void) | null;
  /** Whether the player knows which tracks of this kind there are. */
  tracksKnown(kind: 'audio' | 'subtitles'): boolean;
  /** false where the player has no track of that name. */
  audio(track: string): boolean;
  subtitles(track: string | null): boolean;
  /** The level (0 to 100) and whether it is mute, as one change; 'refused'
   *  where the browser gives the sound only to a click on the page, and then
   *  nothing of it is changed. */
  sound(level: number | undefined, muted: boolean | undefined): 'done' | 'refused';
  /** Leaves the player. */
  leave(): void;
  /** The title on show. */
  title(): { itemId: string; extraId: string | null };
  /** For the device that takes the title over: pauses, saves the place and
   *  gives the play session up, which the server ends. The state from before
   *  the pause, and where it stands. null where that is not known yet, and
   *  nothing is done then. */
  handOver(): Promise<{ state: 'playing' | 'paused'; positionSec: number } | null>;
}

/** back and forward are this far. */
export const STEP_SECONDS = 10;

const refused = (reason: string): Obeyed => ({ answer: { done: false, reason } });
const notNow = () => refused('not_now');
const cannot = () => refused('cannot_play');

/** The title is given up: only for the title it names, also under a dialog,
 *  which goes with its player. */
async function handOver(ask: Ask, player: AskedControls): Promise<Obeyed> {
  if (player.stuck()) return notNow();
  const title = player.title();
  if (ask.itemId !== title.itemId || (ask.extraId ?? null) !== title.extraId) return notNow();
  const handed = await player.handOver();
  if (!handed) return notNow();
  const { state, positionSec } = handed;
  return { answer: { done: true, state, positionSec: Math.floor(positionSec) }, after: () => player.leave() };
}

export async function obeyAsk(ask: Ask, player: AskedControls): Promise<Obeyed> {
  if (ask.do === 'handover') return handOver(ask, player);
  if (player.covered()) return notNow();
  const stuck = ask.do === 'stop' ? null : player.stuck();
  if (stuck) return refused(stuck);
  const done = (after?: () => void): Obeyed => ({
    answer: { done: true, state: player.state(), positionSec: Math.floor(player.position()) },
    ...(after ? { after } : {}),
  });
  const seek = (to: number): Obeyed => {
    const length = player.duration();
    if (!length) return notNow();
    player.seek(Math.max(0, Math.min(length, to)));
    return done();
  };
  // A track the player hasn't got: unless it doesn't know its tracks yet.
  const track = (kind: 'audio' | 'subtitles') => (player.tracksKnown(kind) ? cannot() : notNow());
  switch (ask.do) {
    case 'play':
      if (player.ended()) return notNow();
      return (await player.play()) === 'refused' ? refused('needs_click') : done();
    case 'pause':
      player.pause();
      return done();
    case 'back':
      return seek(player.position() - STEP_SECONDS);
    case 'forward':
      return seek(player.position() + STEP_SECONDS);
    case 'seek':
      return ask.positionSec === undefined ? notNow() : seek(ask.positionSec);
    case 'skip': {
      // It names its part: a late press skips nothing else.
      const part = player.part();
      if (part === null || part !== ask.part) return notNow();
      player.skip(part);
      return done();
    }
    case 'next':
    case 'previous': {
      const open = player.neighbour(ask.do, senderName(ask.from));
      return open ? { answer: { done: true, state: 'loading', positionSec: 0 }, after: open } : notNow();
    }
    case 'audio':
      if (typeof ask.track !== 'string') return cannot();
      return player.audio(ask.track) ? done() : track('audio');
    case 'subtitles':
      if (ask.track === undefined) return cannot();
      return player.subtitles(ask.track) ? done() : track('subtitles');
    case 'volume': {
      if (ask.level === undefined && ask.muted === undefined) return cannot();
      const level = ask.level === undefined ? undefined : Math.max(0, Math.min(100, ask.level));
      return player.sound(level, ask.muted) === 'refused' ? refused('needs_click') : done();
    }
    case 'stop':
      return { answer: { done: true, positionSec: Math.floor(player.position()) }, after: () => player.leave() };
    default:
      return cannot();
  }
}

// ---- the names of the tracks -------------------------------------------------

const TRACK_NAME = /^[A-Za-z0-9._:/-]{1,64}$/;

/** A beat with a name the server does not take is refused whole: such a name
 *  is left out. */
export function fittingName(name: string | null | undefined): string | undefined {
  return typeof name === 'string' && TRACK_NAME.test(name) ? name : undefined;
}

/** The folder of a rendition's playlist beside the master's, as the master
 *  addresses it: "a0", "audio/1". `base` is what the two addresses are read
 *  against. */
export function renditionFolder(playlist: string | undefined, master: string, base: string): string | undefined {
  if (!playlist) return undefined;
  try {
    const at = new URL(playlist, base).pathname;
    const beside = new URL(master, base).pathname.replace(/[^/]*$/, '');
    if (!at.startsWith(beside)) return undefined;
    const rest = at.slice(beside.length);
    const cut = rest.lastIndexOf('/');
    return cut > 0 ? decodeURIComponent(rest.slice(0, cut)) : undefined;
  } catch {
    return undefined;
  }
}

/** A subtitle of the player's as every app names it: the server's id, and
 *  "emb:4" for a stream of the file, which the web calls "emb-4". */
export function subtitleName(id: string): string {
  return id.replace(/^emb-(\d+)$/, 'emb:$1');
}

/** And the player's id of a track named to it. */
export function subtitleId(name: string): string {
  return name.replace(/^emb:(\d+)$/, 'emb-$1');
}

// ---- the beat ----------------------------------------------------------------

export interface BeatFacts {
  loading: boolean;
  /** The video says where it is: false before it has its length. */
  known: boolean;
  positionSec: number;
  durationSec: number;
  rate: number;
  audio: string | undefined;
  /** The subtitle on: null for none. */
  subtitle: string | null;
  volume: number;
  muted: boolean;
  part: Part | null;
}

/** A beat that says what the others are shown, for a server that says
 *  features.devices: an older one refuses `loading`. */
export function fullReport(base: PlayReport, f: BeatFacts): PlayReport {
  const audio = fittingName(f.audio);
  const subtitle = f.subtitle === null ? null : fittingName(subtitleName(f.subtitle));
  return {
    ...base,
    state: f.loading ? 'loading' : base.state,
    // With every state, the start too: the others count the bar on from it.
    ...(f.known ? { positionSec: Math.max(0, Math.floor(f.positionSec)) } : {}),
    ...(f.durationSec > 0 ? { durationSec: Math.round(f.durationSec) } : {}),
    rate: f.rate,
    ...(audio !== undefined ? { audio } : {}),
    ...(subtitle !== undefined ? { subtitle } : {}),
    volume: Math.max(0, Math.min(100, Math.round(f.volume * 100))),
    muted: f.muted,
    part: f.part,
  };
}
