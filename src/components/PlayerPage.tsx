import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from 'react-oidc-context';
import { Captions, Volume2, VolumeX, Maximize, Minimize, Play, Pause, ArrowLeft, House, Loader2, Info, X, Settings, SkipForward, ChevronLeft, ChevronRight, Gauge, AlertTriangle, Youtube, Rewind, FastForward, ZoomIn, MonitorSmartphone } from 'lucide-react';
import Hls from 'hls.js';
import { isBingeContinuation, recordEpisodePlay } from '../lib/settings';
import { holdSettings, usePlaybackSettings } from '../hooks/usePlaybackSettings';
import {
  MENU_HEADER,
  MENU_HEADERS,
  OVER_PICTURE,
  PICTURE_BUTTON,
  PICTURE_BUTTON_ON,
  PICTURE_CARD,
  PLAYBACK_RATES,
  SUBTITLES_LIST,
  SUBTITLES_MENU,
  UNMUTE_CHIP,
  WAITING_LINE,
  WAITING_SQUARE,
  speedName,
  waitingPanel,
} from '../lib/playerMenus';
import { TRY_AGAIN, removedTitle, streamFailureReason } from '../lib/loadFailure';
import { START_PLAYBACK, START_PLAYBACK_BUTTON, UNMUTE, UNMUTE_LOOK } from '../lib/chromeWords';
import { playFromPress } from '../lib/startPlayback';
import { isPersonsPause } from '../lib/outsidePause';
import { newId } from '../lib/plainHttp';
import { HELD_FRAME, frameToHold, releasesHeldFrame } from '../lib/heldFrame';
import {
  FURTHER_TAP_MS,
  SECOND_TAP_MS,
  SKIP_MARK,
  SKIP_MARK_PLACE,
  SKIP_SECONDS,
  halfAt,
  markWords,
  skipTarget,
  tap,
  tapCounts,
  tapElsewhere,
  type Half,
  type Taps,
} from '../lib/doubleTap';
import { FILL_SCREEN, pictureAreaOf } from '../lib/pictureFit';
import { fullscreenWay, pressFullscreen, type FullscreenVideo } from '../lib/fullscreen';
import { usePictureLayers } from '../hooks/usePictureLayers';
import { renewStreamToken, useStreamToken } from '../hooks/useStreamToken';
import { usePlaySession } from '../hooks/usePlaySession';
import { countdownStands, isPausedNotWaiting, useCountdown } from '../hooks/useCountdown';
import { DroppedSource, RESUME_WAIT_MS, askAgain, refusalCode, reportOf, retryAfterMs, withPass, type PlaySession } from '../lib/playSession';
import { PlayingElsewhere, StreamStopped } from './StreamLimits';
import { parseTrickplayVTT, findTrickplayCue, type TrickplayCue } from '../lib/trickplay';
import { fileAutoReport } from '../lib/errorReporter';
import { isNotFoundStatus } from '../lib/reportPolicy';
import { BASE_NOSLASH, toApp } from '../lib/basepath';
import { OPENED_PARAM, episodeAddress, openedFromApp, playerBack } from '../lib/playerBack';
import { markWatched, saveProgress, type PlayerWriter } from '../lib/playerWrites';
import { tabMayWrite } from '../auth/tabAccount';
import { episodeCode, fileNeighbours, seasonEpisodes, type FileEpisode } from '../lib/episodeFiles';
import { audioChipLabel, audioRenditionFor, normalizeLang } from '../lib/languages';
import { audioRows, mergeSubtitles, webSidecars, type Subtitle, type SubtitlesResponse, type TrackInfo } from '../lib/trackMenus';
import { AudioChoices, MenuChoice, SubtitleChoices } from './TrackMenus';
import { SegmentSpans } from './SegmentMarks';
import { clockTime } from '../lib/clock';
import { NO_AUDIO_PICK, answerPicksAudio, personPicked, playerPicked, startingTrack, type AudioPick } from '../lib/audioPick';
import { audioPickOf, pickedAudio, pickedSubtitle, readTrackPicks, subtitlePickOf, type TrackPicks } from '../lib/trackPicks';
import { NOT_SERVED, answerLine, servedLabel, type Served } from '../lib/switchHistory';
import {
  NO_SIDECARS,
  NO_SUBTITLE,
  afterSidecarRead,
  autoSubtitle,
  listedOn,
  offersSubtitles,
  subtitleOn,
  menuEntries,
  playerChooses,
  serverSubtitleLanguages,
  subtitleEntries,
  subtitleMenu,
  viewerPicks,
  type SidecarList,
  type SubtitleChoice,
  type SubtitleEntry,
} from '../lib/subtitles';
import { CUES_DRAWN_BY_PAGE, cueCss, shownLines, type CueLine } from '../lib/subtitleLook';
import { CONTROLS_PACE, SubtitleOverlay } from './SubtitleOverlay';
import {
  downgradeStep,
  isLadderQuality,
  leaveSource,
  mediaFallback,
  networkFallback,
  onTheFlyQuality,
  restorePosition,
  stallAction,
  stepDownNotice,
  type LadderQuality,
  type Quality,
  type StepDownWhy,
} from '../lib/playback';
import {
  AUTO,
  ORIGINAL,
  autoLabel,
  chosenQuality,
  ladderRow,
  ladderRows,
  onTheFlyLadder,
  packagedQualityMenu,
  playingLabel,
  playsOriginal,
  type PlayQuality,
  type PlayingLevel,
} from '../lib/qualities';
import { HLS_BASE_CONFIG, startOnFirstVariant } from '../lib/hlsConfig';
import { maxVideoHeight, withoutCodec } from '../lib/caps';
import { extraHeading, extraInfo, playerCalls, type MasterAudio, type MasterVariant } from '../lib/playerMode';
import {
  EventBudget,
  RebufferWatch,
  bandwidthPayload,
  firstFramePayload,
  levelSwitchPayload,
  playMode,
  renditionChanged,
  segmentKind,
  sourceRequested,
  startupClock,
  startupTimeoutPayload,
  type FirstFrame,
  type LoadTimes,
  type QoeKind,
  type Rendition,
  type SegmentKind,
  type StartupClock,
} from '../lib/qoe';
import { extraMasterUrl, findExtra, pickTrailer, trailerFailure, trailerPlayBatch } from '../lib/trailers';
import { useDeviceCaps } from '../hooks/useDeviceCaps';
import { askedFromOf, dropAskedFrom, holdAskedFrom, useAskedPlayer, useNoPlayerAsks } from '../hooks/useAskedPlayer';
import { subjectOf } from '../lib/streamTokenCache';
import { devicesState } from '../hooks/useDevices';
import { fullReport, renditionFolder, subtitleId, type AskedControls, type Part, type PlayerStateName } from '../lib/deviceAsks';
import { fromDevice, senderName } from '../lib/deviceWords';
import { usePlayerDevices } from '../hooks/usePlayerDevices';
import { DEVICE_WORDS, barLine } from '../lib/deviceBarWords';
import { handedOver } from '../lib/deviceMove';
import { fittingName, subtitleName } from '../lib/deviceAsks';
import { useStartOrder } from '../hooks/useStartOrder';
import { forgetReturn, orderFor, returnOf, type Return, type StartOrder } from '../lib/deviceStart';
import { openedInApp } from '../lib/openInPage';
import { startAudio, withEac3 } from '../lib/startTracks';
import { DeviceIcon } from './DeviceIcon';
import { useItem, type ExtraRef, type TrailerRef } from '../hooks/useItem';
import { BugReportDialog } from './BugReportDialog';
import { devicesOffered, feedbackAvailable } from '../lib/runtimeConfig';
import { CouldntLoadPage, StatusPage } from './StatusPage';
import { LOADING_NAME, PLAYER_STATUS, switchingTo } from '../lib/playerStatus';
import { SCREEN_BAR } from '../lib/phoneFrame';

// The class of the player's <video>: its ::cue rule (lib/subtitleLook.ts).
const VIDEO_CLASS = 'chino-player';
const CUE_CSS = cueCss(VIDEO_CLASS);


/**
 * Whether the subtitle's track stays "showing" while the player draws it:
 * in Firefox, which has no picture-in-picture API - nothing tells the page
 * the video is in a window of its own - and whose picture-in-picture window
 * shows the text track that is showing, nothing of the page. Its cues are
 * drawn invisible on the page (cueCss), so the window has the subtitle and
 * the page shows it once. Elsewhere the track is "hidden" until the
 * browser shows the video itself (nativeCues).
 */
function keepsTrackShowing(): boolean {
  try {
    return !('pictureInPictureEnabled' in document) && /\bFirefox\//.test(navigator.userAgent);
  } catch {
    return false;
  }
}

// Numeric → name decoders for the diagnostic log. Kept module-level so the
// effect closure stays small.
function readyStateName(n: number): string {
  return ['HAVE_NOTHING', 'HAVE_METADATA', 'HAVE_CURRENT_DATA', 'HAVE_FUTURE_DATA', 'HAVE_ENOUGH_DATA'][n] ?? String(n);
}
function networkStateName(n: number): string {
  return ['NETWORK_EMPTY', 'NETWORK_IDLE', 'NETWORK_LOADING', 'NETWORK_NO_SOURCE'][n] ?? String(n);
}
function mediaErrorName(n: number): string {
  return ['', 'ABORTED', 'NETWORK', 'DECODE', 'SRC_NOT_SUPPORTED'][n] ?? String(n);
}
// Seconds buffered past the playhead, in the range that holds it.
function bufferedAheadOf(v: HTMLMediaElement): number {
  const b = v.buffered;
  for (let i = 0; i < (b?.length ?? 0); i++) {
    if (v.currentTime >= b.start(i) - 0.1 && v.currentTime <= b.end(i)) return b.end(i) - v.currentTime;
  }
  return 0;
}
function bufferedRanges(v: HTMLMediaElement): string {
  const b = v.buffered;
  if (!b || b.length === 0) return '[]';
  const out: string[] = [];
  for (let i = 0; i < Math.min(b.length, 3); i++) {
    out.push(`${b.start(i).toFixed(1)}-${b.end(i).toFixed(1)}`);
  }
  if (b.length > 3) out.push(`+${b.length - 3} more`);
  return '[' + out.join(', ') + ']';
}

interface PlayInfo {
  filename: string;
  container: string;
  video_codec: string;
  audio_codec: string;
  width: number;
  height: number;
  duration_ms: number;
  mode: 'passthrough' | 'remux' | 'transcode' | 'packaged';
  reason: string;
  // Encoder the server is actually using. "libx264" when the pod has
  // no GPU; "h264_nvenc" when NVENC is active. Only meaningful when
  // mode === 'transcode'; passthrough/packaged/remux paths don't
  // re-encode so the source codec stays authoritative.
  encoder?: 'libx264' | 'h264_nvenc' | string;
  // packaged: Auto and the rungs the client may pick (lib/qualities.ts),
  // null for one rendition; transcode: high, medium, low. The player starts
  // on q=high whatever default_quality says - it asks before /play/info has
  // answered, and on a packaged title high is Auto.
  qualities?: PlayQuality[] | null;
  default_quality?: string;
  audio_tracks?: TrackInfo[];
  subtitle_tracks?: TrackInfo[];
  // Where the title's picture is in its coded frame, as fractions of it -
  // the same for every rendition; absent where unknown or the whole frame
  // (lib/pictureFit.ts). The player fits that to the screen, not the frame.
  pictureArea?: { left: number; top: number; width: number; height: number };
}

// Where the player once kept the last subtitle language picked in its
// menu - read instead of the Settings preference, which it never saw. The
// Settings value is the one read now; the old key is dropped on mount.
const LEGACY_SUB_LANG_KEY = 'chino:preferredSubLang';

interface SwitchEntry {
  ts: number;
  label: string;
  reason: 'manual' | 'auto' | 'stall' | 'startup';
  detail?: string;
}

// Per-rung encoder settings of the transcode ladder, mirrored from the
// stream service's QualityLadder. Used in the Playback info dialog to
// show what the user is actually asking ffmpeg for. The frame each rung
// encodes is the server's to say, by its quality name (the ladder's).
const QUALITY_SPEC: Record<LadderQuality, { vcodec: string; crf: string; abps: string }> = {
  high:   { vcodec: 'libx264', crf: '23', abps: '192 kbps' },
  medium: { vcodec: 'libx264', crf: '26', abps: '128 kbps' },
  low:    { vcodec: 'libx264', crf: '28', abps: '96 kbps'  },
};

interface TelemetryEvent {
  ts: number;
  kind: string;
  itemId?: string;
  payload?: Record<string, unknown>;
}

// A fetch hls.js has under way: what it is, and the fragment (its live load
// stats and its level).
interface InFlight {
  kind: SegmentKind;
  frag: { stats: LoadTimes; level: number };
}

// What the player keeps of playback quality for a mount (lib/qoe.ts).
interface QoeState {
  /** The attempt's: the mount's, or Try again's. */
  clock: StartupClock;
  /** The attempt's first frame, measured, and whether it went out. */
  frame: FirstFrame | null;
  frameSent: boolean;
  /** Without a frame callback: where the playhead was first seen playing (-1
   *  for not yet), and when the element last said playing. */
  lastTime: number;
  playingAt: number | null;
  rebuffer: RebufferWatch;
  budget: EventBudget;
  inflight: { video: InFlight | null; audio: InFlight | null };
  /** The last video segment buffered, and its level. */
  lastVideo: { stats: LoadTimes; durationSec: number; rendition: Rendition | null } | null;
  lastVideoLevel: number;
  /** The rendition on screen; the number of the source playing; the one a
   *  pick in the quality menu asked for. */
  rendition: Rendition | null;
  source: number;
  manualSource: number;
}

function newQoeState(): QoeState {
  return {
    clock: startupClock(0, performance.now(), document.visibilityState === 'visible'),
    frame: null,
    frameSent: false,
    lastTime: -1,
    playingAt: null,
    rebuffer: new RebufferWatch(),
    budget: new EventBudget(),
    inflight: { video: null, audio: null },
    lastVideo: null,
    lastVideoLevel: -1,
    rendition: null,
    source: 0,
    manualSource: -1,
  };
}

// How close to the page going into the background a pause is the browser's.
const BROWSER_PAUSE_MS = 1_000;
// How long another device's play waits to see whether the browser refuses it,
// within the 3 seconds the asker waits.
const ASKED_PLAY_MS = 2_000;
/** How long a save that somebody waits for is waited for. */
const SAVE_WAIT_MS = 1_000;
const inPictureInPicture = (v: HTMLVideoElement) =>
  document.pictureInPictureElement === v
  || (v as { webkitPresentationMode?: string }).webkitPresentationMode === 'picture-in-picture';

// How long a title may take to show its first frame before the player
// gives up and says so.
const STARTUP_DEADLINE_MS = 20_000;

// The path this document was loaded at. The app puts a page at another
// address itself after a sign-in's return (auth/oidc.ts); a player mounted
// that way was not opened from a page of the app (lib/playerBack.ts).
const LOADED_AT = window.location.pathname;

// The player's writes for the account go only under the account this tab
// was loaded for (lib/tabAccount.ts, lib/playerWrites.ts).
const PLAYER_WRITES: PlayerWriter = {
  mayWrite: tabMayWrite,
  send: (url, init) => fetch(url, init),
};

// Map of human label → MIME type with codec parameters, used to probe what
// THIS browser can actually decode. Lets the info popup explain why we're
// transcoding (or remuxing) for the specific client.
const CODEC_PROBES: { label: string; mime: string }[] = [
  { label: 'H.264 (AVC)',  mime: 'video/mp4; codecs="avc1.42E01E"' },
  { label: 'H.265 (HEVC)', mime: 'video/mp4; codecs="hvc1.1.6.L93.B0"' },
  { label: 'VP9',          mime: 'video/webm; codecs="vp9"' },
  { label: 'AV1',          mime: 'video/mp4; codecs="av01.0.05M.08"' },
  { label: 'AAC',          mime: 'audio/mp4; codecs="mp4a.40.2"' },
  { label: 'MP3',          mime: 'audio/mpeg' },
  { label: 'Opus',         mime: 'audio/webm; codecs="opus"' },
  { label: 'AC-3',         mime: 'audio/mp4; codecs="ac-3"' },
  { label: 'E-AC-3',       mime: 'audio/mp4; codecs="ec-3"' },
  { label: 'DTS',          mime: 'audio/mp4; codecs="dts"' },
];

function probeClientCodecs(): { label: string; supported: boolean }[] {
  const v = typeof document !== 'undefined' ? document.createElement('video') : null;
  return CODEC_PROBES.map(({ label, mime }) => {
    let supported = false;
    if (typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported) {
      supported = MediaSource.isTypeSupported(mime);
    }
    // canPlayType returns "" / "maybe" / "probably". Use it as a second
    // signal — MSE can decline things <video> handles natively (e.g.
    // some MP3 / AC-3 paths).
    if (!supported && v) {
      const cpt = v.canPlayType(mime);
      supported = cpt === 'probably' || cpt === 'maybe';
    }
    return { label, supported };
  });
}

interface PlayerPageProps {
  itemId: string;
  /** One of the title's extras, played instead of the title (ExtraPlayerPage). */
  extra?: PlayerExtra;
}

/** An extra the player plays: one of the title's extras, as the title's
 *  detail lists it, and what the player says around it. */
export interface PlayerExtra {
  /** The extra: its id, its name and its master (play_path). */
  ref: ExtraRef;
  /** The title's name, for the heading: "Sintel · Trailer". */
  titleName: string;
  /** The title's trailer online, offered where this one is not there or
   *  does not play. */
  online: TrailerRef | null;
}

// A <video>'s audio tracks, where the browser plays HLS itself (Safari):
// one per rendition of the master's audio group.
type NativeAudioVideo = HTMLVideoElement & {
  audioTracks?: EventTarget & {
    readonly length: number;
    [index: number]: { label: string; language: string; enabled: boolean };
  };
};

/** Why there is no player for another device's ask, by the session's state;
 *  null where there is one (hooks/useAskedPlayer.ts). */
const NO_PLAYER_REASON = {
  open: null,
  none: null,
  opening: 'not_now',
  busy: 'too_many_streams',
  stopped: 'session_ended',
  missing: 'title_not_found',
  moved: 'not_now',
} as const;

/** The player before it is one, and one that goes without a word. */
const waiting = (
  <div className="fixed inset-0 bg-black text-white flex items-center justify-center">
    <div role="status" className={WAITING_SQUARE}>
      <Loader2 aria-hidden className="w-8 h-8 animate-spin text-chino-fg" />
      <span className="sr-only">{LOADING_NAME}</span>
    </div>
  </div>
);

/**
 * Standalone HTML5 player page. Opens in its own tab from MediaCard via
 * /player/<itemId>. Mounts under AuthGate, so the bearer is always present.
 *
 * Subtitle list comes from `/api/v1/items/<id>/subtitles` (best-effort —
 * 404 / empty means we just don't show the captions menu).
 *
 * With `extra` it plays one of the title's extras instead - its trailer, a
 * teaser - as it plays a title: the extra's master (play_path) asked for as
 * the title's is, the same controls, keyboard and menus, the quality and
 * audio menus from what that master lists (lib/playerMode.ts extraInfo).
 * None of the title's calls (playerCalls): no /play/info, segments,
 * subtitles, trickplay, progress, resume or watched, so no Skip Intro, Up
 * next or next episode either, and nothing in Continue watching; one
 * trailer_play is all it reports. It starts at 0, and closes at its end,
 * on Escape and on Back: back where the viewer came from.
 *
 * Either way it is a play session (spec/portal/people.md), opened before
 * anything is asked for a stream: the player mounts once the session is
 * open, or once there is none (a server from before them, an opening that
 * failed), and is gone when the session is stopped.
 */
export function PlayerPage({ itemId, extra }: PlayerPageProps) {
  // A start of another device that this player carries out, or, after one that
  // came to nothing, how the title it left is found again (lib/deviceStart.ts).
  const extraId = extra?.ref.id ?? null;
  const [{ order, back }] = useState(() => {
    const order = orderFor(itemId, extraId);
    return { order, back: order ? null : returnOf(itemId, extraId) };
  });
  useEffect(() => order?.attach(), [order]);
  useEffect(() => forgetReturn(), []);
  const { state, session } = usePlaySession('play', { itemId, extraId: extra?.ref.id }, order?.wish.session);
  useNoPlayerAsks(NO_PLAYER_REASON[state.kind]);
  // Where no player comes up for a start, whoever asked is told, and no
  // dialog is left standing.
  useEffect(() => {
    if (!order || order.over) return;
    const { kind } = state;
    // With a session to take over, a player needs one of its own.
    if (kind === 'busy') order.fail(order.wish.session ? 'not_now' : 'too_many_streams');
    else if (kind === 'missing') order.fail('title_not_found');
    else if (kind === 'stopped' || kind === 'moved' || (kind === 'none' && order.wish.session)) order.fail('not_now');
  }, [order, state]);
  // Moved to another device: the player goes, where back leads.
  useEffect(() => {
    if (state.kind !== 'moved') return;
    if (window.history.length > 1) window.history.back();
    else window.location.assign(toApp('/'));
  }, [state.kind]);
  if (order && !order.over?.done && (state.kind === 'busy' || state.kind === 'missing' || state.kind === 'stopped')) return waiting;
  switch (state.kind) {
    case 'open':
    case 'none':
      if (session) {
        const pass = state.kind === 'open' ? state.pass : undefined;
        return <Player itemId={itemId} extra={extra} session={session} sessionPass={pass} order={order} back={back} />;
      }
      break;
    case 'stopped':
      return <StreamStopped state={state} />;
    case 'missing':
      return extra ? <TrailerNotAvailable online={extra.online} /> : <StatusPage title={removedTitle('title')} />;
    case 'busy':
      return (
        <div className="fixed inset-0 bg-black">
          {session ? (
            <PlayingElsewhere
              maxStreams={state.maxStreams}
              sessions={state.sessions}
              session={session}
              onCancel={() => {
                if (window.history.length > 1) window.history.back();
                else window.location.assign(toApp('/'));
              }}
            />
          ) : null}
        </div>
      );
  }
  return waiting;
}

// How long after the browser had cause to move its text tracks one going off
// is its doing, and how long the viewer's Off stands before it counts.
const TRACKS_STIR_MS = 3_000;
const OFF_STANDS_MS = 1_000;

function Player({
  itemId,
  extra,
  session,
  sessionPass,
  order,
  back,
}: PlayerPageProps & {
  /** The player's play session, and its pass while one is open. */
  session: PlaySession;
  sessionPass: string | undefined;
  /** The start of another device it carries out, and the way back to it. */
  order: StartOrder | null;
  back: Return | null;
}) {
  const auth = useAuth();
  // A title, or one of its extras: the same player, without the title's
  // calls for an extra (lib/playerMode.ts). Fixed for the mount - App keys
  // the page by its route.
  const calls = playerCalls(extra ? 'extra' : 'title');
  const extraPlayPath = extra?.ref.play_path ?? '';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // The canvas a PGS subtitle's pictures are drawn on, over the player
  // (hooks/usePictureLayers.ts): libpgs-js reads the track and syncs to
  // videoRef's currentTime via its own listener, and draws onto a plane of
  // its own off screen; each picture is drawn from there to where it
  // belongs. The canvas is keyed per active PGS sub id in JSX (see render);
  // this ref points at whichever is mounted.
  const pgsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const hideTimer = useRef<number | null>(null);

  // The title's sidecars as /subtitles last listed them, their addresses
  // without the stream token (mergedSubs adds it). A read that fails keeps
  // the list read before it (lib/subtitles.ts afterSidecarRead).
  const [sidecars, setSidecars] = useState<SidecarList<Subtitle>>(NO_SIDECARS);
  // Whether /subtitles and /play/info have answered (or failed): the
  // default subtitle is decided once both track lists and the audio
  // language are known.
  const [subsSettled, setSubsSettled] = useState(false);
  const [infoSettled, setInfoSettled] = useState(false);
  // The listed subtitle on - one at a time, null for off - and whether the
  // viewer picked it (lib/subtitles.ts): the player's choice until they do,
  // theirs for the rest of the playback after. What the player shows is
  // activeSubId: that one, else the foreign-language parts.
  const [subChoice, setSubChoice] = useState<SubtitleChoice>(NO_SUBTITLE);
  // The subtitle languages the server is set up for (GET
  // /api/v1/subtitles/languages, asked once a session); null until known.
  const [serverSubLangs, setServerSubLangs] = useState<readonly string[] | null>(null);
  // What the text subtitle on shows now, as SubtitleOverlay draws it.
  const [subLines, setSubLines] = useState<CueLine[]>([]);
  // The browser shows the video itself - picture-in-picture, a phone's
  // own fullscreen - where the page's overlay is not seen: it draws the
  // text subtitle then, by the ::cue rule.
  const [nativeCues, setNativeCues] = useState(false);
  // How much of the player's bottom the controls cover: a subtitle goes up
  // above them while they show.
  const [bottomBarHeight, setBottomBarHeight] = useState(0);
  // Live offset in seconds applied to every cue of the active track.
  // Mutating cue.startTime / endTime is destructive, so each cue's times as
  // its file has them are kept, and the offset counts from those: a track
  // loaded again takes it once, and nudges never compound.
  const [subOffsetSec, setSubOffsetSec] = useState(0);
  const cueTimesRef = useRef(new WeakMap<TextTrackCue, { start: number; end: number }>());
  const [title, setTitle] = useState<string>('');
  // Episode coordinates + resolved series title, so the chrome can show
  // "Series — S01E02 · Episode" for episodes. season/episode come from the
  // item payload; the series title is fetched via parent_id (see below).
  const [episodeMeta, setEpisodeMeta] = useState<{ season?: number; episode?: number; episodeEnd?: number } | null>(null);
  const [seriesTitle, setSeriesTitle] = useState<string>('');

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  // Buffered-ahead percentage relative to the catalog/effective duration.
  // Updated on the video's onProgress (the spec event for "more bytes
  // arrived"). Drives the lighter overlay on the seek bar so the user
  // can see how far the network has fetched past the playhead.
  const [bufferedPct, setBufferedPct] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  // Single menu-open key — at most one popover is open at any time.
  // Clicking another menu's trigger replaces the current one instead
  // of stacking. Outside-click + Esc set it to null; the auto-hide
  // timer is suspended while it's non-null so a menu can't disappear
  // mid-selection.
  type MenuKey = 'audio' | 'quality' | 'speed' | 'captions' | 'devices';
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const toggleMenu = (m: MenuKey) => setOpenMenu((o) => (o === m ? null : m));
  const audioMenuOpen = openMenu === 'audio';
  const qualityMenuOpen = openMenu === 'quality';
  const speedMenuOpen = openMenu === 'speed';
  const showCaptionsMenu = openMenu === 'captions';
  // (legacy showCaptionsMenu/setShowCaptionsMenu removed — driven by `openMenu` above.)
  // Start in the buffering state so the loading overlay is visible the
  // instant PlayerPage mounts — before <video> has had a chance to fire
  // its own `waiting` event. Cleared once the first frame is decoded
  // (onPlaying / onCanPlay).
  const [buffering, setBuffering] = useState(true);
  const [autoplayMuted, setAutoplayMuted] = useState(false);
  const [needsClickToPlay, setNeedsClickToPlay] = useState(false);

  // True movie duration from the catalogue / probe. Fragmented MP4 streams
  // (transcode + remux modes) don't carry a reliable duration in the moov
  // atom, so <video>.duration is often NaN or 0:01 — we fall back to this.
  const [apiDurationSec, setApiDurationSec] = useState(0);
  // Pick the reliable source. Order of preference:
  //   1. video.duration — the HLS playlist sums each segment's
  //      EXTINF, which matches the actually-playable window.
  //   2. apiDurationSec — populated ONLY from /play/info (ffprobe on
  //      the source), not from the item-level duration which TMDB
  //      rounds up to the nearest minute and would misalign the
  //      intro/credits overlays.
  // Fragmented-MP4 modes still hit case 2 because video.duration
  // stays unset until the first manifest parse.
  const effectiveDuration = useMemo(() => {
    const fromVideo = isFinite(duration) && duration > 0 ? duration : 0;
    return fromVideo > 0 ? fromVideo : apiDurationSec;
  }, [duration, apiDurationSec]);

  // Refs mirroring state that handlers registered in useEffects with
  // `[]` deps (or the hls.js handlers, bound once per source) read to
  // get always-current values (closures capture mount-time state).
  const apiDurationSecRef = useRef(apiDurationSec);
  useEffect(() => { apiDurationSecRef.current = apiDurationSec; }, [apiDurationSec]);
  const effectiveDurationRef = useRef(effectiveDuration);
  useEffect(() => { effectiveDurationRef.current = effectiveDuration; }, [effectiveDuration]);

  // An extra has no /play/info: it is packaged, and its master says the
  // rest once it is in (describeExtra).
  const [info, setInfo] = useState<PlayInfo | null>(() => (extra ? extraInfo({ durationMs: extra.ref.duration_ms }) : null));
  const infoRef = useRef<PlayInfo | null>(info);
  useEffect(() => { infoRef.current = info; }, [info]);
  // Once /play/info has answered, a first frame waiting for its mode goes out.
  const infoSettledRef = useRef(infoSettled);
  useEffect(() => {
    infoSettledRef.current = infoSettled;
    if (infoSettled) reportFirstFrame(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infoSettled]);
  const [infoOpen, setInfoOpen] = useState(false);
  const clientCodecs = useMemo(probeClientCodecs, []);

  // Adaptive-bitrate state. streamQuality is the ?q= the player asks with
  // (lib/playback.ts Quality): on the fly, the transcode ladder's rung; on
  // a packaged title Auto - the high it starts with, or auto - or the rung
  // the viewer picked in the menu. Under HLS the media element's
  // currentTime IS the position in the title, whatever the rung: a switch
  // rebuilds the source and seeks it back there (pendingSeekRef below).
  // An extra is packaged: Auto, its ladder, from the start.
  const [streamQuality, setStreamQuality] = useState<Quality>(extra ? AUTO : 'high');
  const streamQualityRef = useRef(streamQuality);
  useEffect(() => { streamQualityRef.current = streamQuality; }, [streamQuality]);
  // (legacy qualityMenuOpen/setQualityMenuOpen removed — driven by `openMenu` above.)
  const [qualityNotice, setQualityNotice] = useState<string | null>(null);
  // A quality change the player made by itself, whose notice waits for the
  // name of the quality it went to (stepDownNotice): the server's, from
  // /play/info or the master of the new source (the effect below); previous,
  // the name of a rung left because it couldn't be streamed.
  const [pendingNotice, setPendingNotice] = useState<{ quality: Quality; why: StepDownWhy; previous?: string; ms: number } | null>(null);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const stallCountRef = useRef<{ count: number; firstAt: number }>({ count: 0, firstAt: 0 });
  // Wall-clock timestamp of the last auto-downgrade. Prevents
  // back-to-back downgrades when the new (lower) quality also stalls
  // a few times before its own buffer fills — keeps each downgrade
  // distinct rather than cascading high → medium → low in one minute.
  const lastAutoDowngradeAtRef = useRef(0);
  // Snapshot of v.currentTime at the moment of the last `waiting`
  // event. If currentTime advanced between the previous waiting and
  // this one, the buffer underrun was followed by recovery — not a
  // real stall worth counting toward a downgrade.
  const lastWaitingCtRef = useRef(-1);
  // forceTranscode flips on when a passthrough/remux stream stalls badly
  // on a flaky network — a ?q= below High puts it on the server's
  // transcode ladder, and the quality switcher becomes available to step
  // bandwidth down. Never for a packaged title: the server serves its
  // package whatever ?q= says - its ladder, or the rung picked - and never
  // a transcode (lib/playback.ts).
  const [forceTranscode, setForceTranscode] = useState(false);
  const forceTranscodeRef = useRef(forceTranscode);
  useEffect(() => { forceTranscodeRef.current = forceTranscode; }, [forceTranscode]);

  // The position a rebuilt source must go back to. Whatever rebuilds the
  // source — a quality, caps or audio switch, a stall, a fault, a tab
  // resumed after a long time hidden, Try again — stashes the playhead
  // here first; the next loadedmetadata (and hls.js's startPosition)
  // puts it back. A resume position waits here for the first source too.
  // Where a start, or the way back from one, says to begin; else the title's
  // own saved place.
  const beginAt = order?.wish.positionSec ?? (back && back.positionSec > 1 ? back.positionSec : null);
  const pendingSeekRef = useRef<number | null>(beginAt);

  // User-intent gate for the loadedmetadata autoplay path. Every <video
  // src> change refires loadedmetadata, and tryAutoplay() there will
  // resume the video — that's wrong when the user had explicitly hit
  // pause and the src change was internal (token silent-renew, quality
  // switch, audio switch). Defaults to true (page opens with the intent
  // to watch); explicit user pause flips it false, explicit user play
  // flips it back. The element's own pause and play count too where they are
  // the person's - a media key, a headset, the picture-in-picture window -
  // and not the browser's (buffering, stall, src reload), which would defeat
  // the gate (takePause, onPlay).
  // A title being started for another device is loaded and held.
  const userWantsPlayingRef = useRef(!order && !back?.paused);
  // The source on the element has loaded and not been taken down; and the wish
  // went on the element's word alone (takePause).
  const sourceUpRef = useRef(false);
  const pausedByElementRef = useRef(false);
  // A pause that comes as the page goes into the background is the browser's
  // own, not the viewer's (onPause, and the page's visibility).
  const browserPausedRef = useRef(false);
  const pausedAtRef = useRef(0);
  const hiddenAtRef = useRef(0);
  // This source has been paused: its next play is the viewer's act, not the
  // source starting by itself (onPlay).
  const pausedSourceRef = useRef(false);
  // A pause nobody pressed in the player: the person's takes their wish to
  // play with it (lib/outsidePause.ts).
  const takePause = (v: HTMLVideoElement) => {
    const persons = isPersonsPause({
      wanted: userWantsPlayingRef.current,
      paused: v.paused,
      sourceUp: sourceUpRef.current,
      browsers: browserPausedRef.current,
      ended: v.ended,
      failed: !!v.error,
      startPending: startPendingRef.current,
      aheadSec: bufferedAheadOf(v),
    });
    if (!persons) return;
    userWantsPlayingRef.current = false;
    pausedByElementRef.current = true;
  };
  // A source about to be taken down for another: a pause the element has not
  // told of yet is read first, so that the next one stays paused too.
  const keepPause = () => {
    const v = videoRef.current;
    if (v) takePause(v);
    sourceUpRef.current = false;
  };

  // The video muted by the player, not the viewer: the browser refused to
  // start it with its sound (tryAutoplay) - "unmute" shows. And the start
  // button: the browser refused to start it at all. Refs beside the state,
  // for the keyboard's handler, which is bound once.
  const playerMutedRef = useRef(false);
  const startPendingRef = useRef(false);
  const setPlayerMuted = (m: boolean) => {
    playerMutedRef.current = m;
    setAutoplayMuted(m);
  };
  const setStartPending = (pending: boolean) => {
    startPendingRef.current = pending;
    setNeedsClickToPlay(pending);
  };
  // A title being started for another device is held: until the order plays
  // it, no press and no key of the browser's starts it.
  const startHolds = () => !!order && !order.over && !order.going;
  // The viewer's press of play - the start button, the bar's play, the
  // space key, a click on the picture. Where the player muted the video,
  // the press brings its sound, unmuted in the press itself before play()
  // (lib/startPlayback.ts): a browser lets the sound start only inside the
  // gesture, so a second press is never needed, and "unmute" goes with
  // it. A browser that refuses even the press its sound plays it muted,
  // with "unmute"; one that refuses it altogether shows the start button
  // again.
  const pressPlay = (v: HTMLVideoElement) => {
    if (startHolds()) return;
    session.act();
    notePlayPressed(v);
    userWantsPlayingRef.current = true;
    const unmute = playerMutedRef.current || startPendingRef.current;
    const fromStart = startPendingRef.current;
    setStartPending(false);
    if (unmute) setPlayerMuted(false);
    void playFromPress(v, unmute).then((outcome) => {
      if (!unmute || outcome === 'sound') return;
      setPlayerMuted(true);
      if (outcome === 'refused' && fromStart) setStartPending(true);
    });
  };
  const startFromButton = () => {
    const v = videoRef.current;
    if (v) pressPlay(v);
  };
  const userTogglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      pressPlay(v);
    } else {
      userWantsPlayingRef.current = false;
      v.pause();
    }
  };

  // Switch history: every mode / quality transition gets a timestamp +
  // reason. Displayed in the Playback info dialog so the user can see
  // when and why the player flipped pipelines (e.g. bandwidth-triggered
  // auto-downgrade). Capped at 16 entries.
  const [switchHistory, setSwitchHistory] = useState<SwitchEntry[]>([]);
  const recordSwitch = (label: string, reason: SwitchEntry['reason'], detail?: string) => {
    setSwitchHistory((h) => [...h, { ts: Date.now(), label, reason, detail }].slice(-16));
  };
  // The way the last answer of /play/info said the title is served, and for
  // which title (lib/switchHistory.ts): only a title's first answer, or one
  // that says another way, adds a line.
  const servedRef = useRef<Served>(NOT_SERVED);

  // The line under the spinner while the player does something the
  // spinner alone doesn't say - reconnecting, a switch the viewer picked
  // (lib/playerStatus.ts); none while a title starts. Cleared by the next
  // `playing` event.
  const [actionLabel, setActionLabel] = useState<string | null>(null);

  // Terminal playback failure — set when the player gives up: a title
  // that shows no frame within STARTUP_DEADLINE_MS, a stream the hls
  // circuit breakers give up on (network unreachable, decode error even
  // on transcode, or an unrecoverable error type). `title` and `label`
  // are what the error overlay says; `tech` is the raw signature the
  // manual bug-report dialog shows under its details and sends.
  const [fatalError, setFatalError] = useState<{ title: string; label: string; tech: string } | null>(null);
  // The last picture a quality pick holds on screen while the new quality
  // loads (lib/heldFrame.ts): the canvas it is drawn on, the source it was
  // held on (null for none), and whether it shows.
  const heldFrameRef = useRef<HTMLCanvasElement | null>(null);
  const heldOnRef = useRef<number | null>(null);
  const [frameHeld, setFrameHeld] = useState(false);
  const [bugDialogOpen, setBugDialogOpen] = useState(false);
  // The ticket the give-up's automatic report became, to say so on the
  // overlay (null: none filed, or not yet).
  const [reportedId, setReportedId] = useState<number | null>(null);
  // One attempt = from the page opening, or from Try again, to the first
  // frame. The startup deadline is per attempt.
  const [attempt, setAttempt] = useState(0);
  const startedRef = useRef(false);
  const gaveUpRef = useRef(false);
  // No such title: the item or its stream answered 404 (or 410, or 400
  // for an id that is not one). The page says so instead of playing.
  const [notFound, setNotFound] = useState(false);
  const notFoundRef = useRef(false);
  const markNotFound = () => {
    notFoundRef.current = true;
    setNotFound(true);
  };
  // The last stream error hls.js reported, for the give-up's details.
  const lastStreamErrorRef = useRef<{ type: string; details: string; status: number | null; url: string | null } | null>(null);

  // ---- Telemetry batcher + resume + stall recovery state ----
  // sessionId stays stable for the whole player mount so server-side
  // analytics can group events.
  const sessionIdRef = useRef<string>(newId());
  // Buffered telemetry events queued by reportEvent(); flushed every
  // 30s (interval) or on pagehide / unmount.
  const telemetryQueueRef = useRef<TelemetryEvent[]>([]);
  // Playback quality: one record for the mount, its clock started with it.
  const qoeRef = useRef<QoeState | null>(null);
  if (!qoeRef.current) qoeRef.current = newQoeState();
  const qoe = qoeRef.current;
  // Single-shot guard on the resume fetch; none where the place is said.
  const [resumeChecked, setResumeChecked] = useState(() => beginAt !== null);
  // The title's place is given to another device: none is written here after.
  const handedRef = useRef(false);
  // Whether it is known where the title begins: said, or read from the saved
  // place. A read that failed says nothing.
  const placeReadRef = useRef(beginAt !== null || !calls.progress);
  // Force document body to pure black while the player is mounted so
  // any sliver around the wrap (notch / cutout / browser address-bar
  // gap when collapsing) shows as black instead of the chino dark
  // #0d1117. Also forbid scrolling — touch drags shouldn't move the
  // page. Restored on unmount.
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prev = {
      htmlBg: html.style.backgroundColor,
      bodyBg: body.style.backgroundColor,
      bodyOverflow: body.style.overflow,
    };
    html.style.backgroundColor = '#000';
    body.style.backgroundColor = '#000';
    body.style.overflow = 'hidden';
    return () => {
      html.style.backgroundColor = prev.htmlBg;
      body.style.backgroundColor = prev.bodyBg;
      body.style.overflow = prev.bodyOverflow;
    };
  }, []);

  // The picture is fitted, never cropped: the <video> shows its frame whole
  // (object-fit: contain, its default) and the player fits the title's own
  // picture - /play/info's pictureArea, a scope film letterboxed in a 16:9
  // frame - to the screen, the bars cropped (hooks/usePictureLayers.ts).
  // Filled (the fill button, on a screen wider than tall) it covers the
  // screen, its edges cropped. Portrait used to switch to cover, which crops
  // to fill - on a phone held upright, a 2.35:1 film showed a fifth of its
  // width.

  // Cache-bust counter mixed into playUrl after a long tab suspension.
  // Bumping it changes the URL → useEffect tears hls down + rebuilds
  // → fresh master.m3u8 + init + segments. Mobile browsers freeze
  // backgrounded tabs and segments served before the freeze are gone
  // from chino-stream's cache by the time the user comes back; hls.js
  // can't recover that on its own.
  const [reloadKey, setReloadKey] = useState(0);
  // Hard-stall detector: every 2s we sample currentTime; if it hasn't
  // advanced for ~8s while we think we're playing, show the
  // "reconnecting" overlay and recover (lib/playback.ts stallAction):
  // in place first, a rebuilt source at the same position after that.
  const stallWatchRef = useRef<{ lastT: number; lastChange: number; tries: number }>({ lastT: 0, lastChange: 0, tries: 0 });
  const [reconnecting, setReconnecting] = useState(false);
  const reconnectingRef = useRef(false);
  useEffect(() => { reconnectingRef.current = reconnecting; }, [reconnecting]);

  // ---- Audio track selection ----
  // streamAudioIdx is the source audio track to play - the `index` of an
  // entry of /play/info's audio_tracks, from the Settings preference or the
  // audio menu. Each is its own rendition in the master: hls.js (or the
  // browser, natively) switches to it in place, and a source built afresh
  // starts on it (selectAudio below).
  const [streamAudioIdx, setStreamAudioIdx] = useState(0);
  const streamAudioIdxRef = useRef(streamAudioIdx);
  useEffect(() => { streamAudioIdxRef.current = streamAudioIdx; }, [streamAudioIdx]);
  // What the audio to start on was picked for, and whether the person has
  // picked since (lib/audioPick.ts): /play/info answers again at every
  // renewal of the sign-in, and only a title's first answer, or the first
  // for other caps, picks - none once the person has.
  const audioPickRef = useRef<AudioPick>(NO_AUDIO_PICK);
  // The audio and subtitles of this play (lib/trackPicks.ts, 11.C56):
  // picksRef those picked here by the viewer, or kept by the server and found
  // on this title - never a default. storedPicks is what the server keeps,
  // read once where the title begins at its saved place or is started over.
  // Both go with every progress save (sentPicks).
  const picksRef = useRef<TrackPicks>({});
  const [storedPicks, setStoredPicks] = useState<TrackPicks | null>(null);
  const storedPicksRef = useRef<TrackPicks | null>(null);
  const takeStoredPicks = (picks: TrackPicks | null) => {
    storedPicksRef.current = picks;
    setStoredPicks(picks);
  };
  // A kept member this title has no track for goes back as it is, so that a
  // save which clears it at the server (start over, its first seconds) does
  // not lose it. Not one a start from another device names a track over.
  const sentPicks = (): TrackPicks => {
    const stored = storedPicksRef.current;
    const audio = picksRef.current.audio ?? (order?.wish.audio == null ? stored?.audio : undefined);
    const subtitle = picksRef.current.subtitle ?? (order?.wish.subtitle === undefined ? stored?.subtitle : undefined);
    return { ...(audio ? { audio } : {}), ...(subtitle ? { subtitle } : {}) };
  };
  // chooseSub as of the last render, for a listener bound before it.
  const chooseSubRef = useRef<(s: null) => void>(() => undefined);
  // When the browser last had cause to move the text tracks by itself: the
  // source built, the audio switched, the video shown elsewhere.
  const tracksStirredRef = useRef(-Infinity);
  const picksAskedRef = useRef(false);
  // (legacy audioMenuOpen/setAudioMenuOpen removed — driven by `openMenu` above.)

  // ---- Playback speed ----
  // Pure client-side: setting video.playbackRate doesn't touch the
  // stream pipeline (no re-fetch, no quality drop, no transcode work).
  // 1 = normal. preservesPitch defaults true in Chromium 100+, which
  // is what we want — sped-up voice stays intelligible.
  const [playbackRate, setPlaybackRate] = useState(1);
  // (legacy speedMenuOpen/setSpeedMenuOpen removed — driven by `openMenu` above.)
  // Push the current rate onto the live <video> whenever the user
  // picks a new value. The onLoadedMetadata handler also re-applies
  // it after an internal src swap (quality switch / token rotation /
  // tab-resume reload) so a sticky 1.5x carries through.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    try { v.playbackRate = playbackRate; } catch { /* ignore */ }
  }, [playbackRate]);

  // ---- Segments + next-episode state ----
  // Loaded for every item; the "Skip Intro" / "Skip Credits" UI only
  // surfaces when there's data to back it up.
  const [segments, setSegments] = useState<{ kind: string; start_ms: number; end_ms: number; label?: string }[]>([]);
  // Series id is set when the player learns this item is an episode.
  // next-episode is fetched lazily, the first time we enter the credits
  // segment, so we don't blow a request on every play.
  const [parentSeriesId, setParentSeriesId] = useState<string | null>(null);
  // Sibling episodes within the same series, ordered by season+episode.
  // Populated when the current item has a parent_id; powers the
  // prev/next episode controls in the player chrome and the "previous"
  // counterpart to the existing auto-play-next. Each keeps what says which
  // episodes share one file (lib/episodeFiles.ts): the controls step from
  // file to file.
  const [siblingEpisodes, setSiblingEpisodes] = useState<(FileEpisode & { season: number; title: string })[]>([]);
  const [nextEp, setNextEp] = useState<{ id: string; title: string; season_number?: number; episode_number?: number; episodeEnd?: number } | null>(null);
  const [nextEpFetched, setNextEpFetched] = useState(false);
  // Auto-play-next countdown. Active while we're inside a credits segment
  // AND we have a next episode AND the user hasn't cancelled.
  const [autoNextDismissed, setAutoNextDismissed] = useState(false);

  // Post-credits preview countdown. Same shape as autoNext, but armed
  // while the playhead is inside a post-credits "next episode" teaser
  // (a `preview` segment, or a `recap` the analyzer mislabelled after
  // the credits). When auto-play-next is ON the teaser plays and a
  // countdown advances to the next episode; the user can cancel to keep
  // watching. When OFF, only a manual "Next episode" button shows.
  const [previewNextDismissed, setPreviewNextDismissed] = useState(false);

  // Binge-mode auto-skip intro state. Same shape as autoNext: a
  // descending second counter that fires the skip on 0, plus a flag
  // for the user's "Watch intro" cancel.
  const [autoSkipIntroDismissed, setAutoSkipIntroDismissed] = useState(false);

  // Pre-skip-at-prepare. Captured once at mount from `?binge=1`; the
  // resume effect strips the URL flag, so we cache it here for the
  // segments effect below to consume. Cleared after the pre-skip
  // applies so a later segments refresh doesn't double-skip.
  const bingePreSkipPendingRef = useRef<boolean>(false);
  useEffect(() => {
    bingePreSkipPendingRef.current = new URLSearchParams(window.location.search).get('binge') === '1';
  }, []);

  // Whether a page of the app opened the player (lib/playerBack.ts), read
  // once as it mounts, before the resume effect takes the one-time flags
  // off the address: back then goes one step back (goBack), and an episode
  // the player goes on to is told (episodeAddress).
  const [fromApp] = useState(() =>
    openedFromApp({
      referrer: document.referrer,
      here: window.location.href,
      base: BASE_NOSLASH,
      loadedAt: LOADED_AT,
      navigation: (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type ?? null,
      entries: window.history.length,
      inApp: openedInApp(window.history.state),
    }),
  );

  // User-tuned binge settings, as they are now: the account's or the
  // device's (hooks/usePlaybackSettings.ts). isBingeContin gates the auto-skip behaviour to *only*
  // the "you're watching another episode of this series within the
  // 6-hour window" case — fresh sessions still see the intro.
  const { settings } = usePlaybackSettings(serverSubLangs);
  // The audio and subtitle settings the title goes by, held from the first
  // /play/info (or its failure) on, and the server's subtitle languages from
  // the first subtitle on: an answer of the settings' read, or a list, that
  // comes later applies from the next title (docs/chino, settings 16.4.9).
  const heldRef = useRef<{
    title: string;
    settings: ReturnType<typeof holdSettings>;
    languages?: readonly string[] | null;
  } | null>(null);
  const held = () =>
    heldRef.current?.title === itemId ? heldRef.current : (heldRef.current = { title: itemId, settings: holdSettings() });
  const now = heldRef.current?.title === itemId ? heldRef.current : null;
  const tracks = now ? now.settings(now.languages !== undefined ? now.languages : serverSubLangs) : settings;
  const isBingeContin = useMemo(
    () => isBingeContinuation(parentSeriesId ?? undefined, itemId),
    [parentSeriesId, itemId],
  );

  // Displayed playhead lives below, with the segments effect block.

  const token = auth.user?.access_token;
  // The bearer for a stream token minted again (the source's error handler
  // lives for the source, not the render).
  const bearerRef = useRef(token);
  bearerRef.current = token;
  // A stream token minted again since a fragment last loaded: once, then a
  // 401 goes the usual way to the give-up.
  const streamRenewedRef = useRef(false);

  // Shared stream token — minted once per session via
  // /me/stream-token, cached in sessionStorage (see useStreamToken).
  // Used in <video src>, <track src> for embedded subs, and (by
  // useItems / useItem / useContinueWatching) in <img src> for
  // posters / backdrops. The 6 h TTL means OIDC silent renewals
  // don't rotate any of those URLs.
  const streamToken = useStreamToken() ?? undefined;
  // The pagehide beacon's listener is registered per bearer, not per stream
  // token; it reads the token through this ref so it never sends a stale one.
  const streamTokenRef = useRef(streamToken);
  streamTokenRef.current = streamToken;
  // What every address of the playback carries: the session's pass, else the
  // stream token.
  const playPass = sessionPass ?? streamToken;
  const playPassRef = useRef(playPass);
  playPassRef.current = playPass;
  const sessionPassRef = useRef(sessionPass);
  sessionPassRef.current = sessionPass;
  // Once in a session, hls.js takes the pass as it is when it asks
  // (xhrSetup) - the next session's, or the stream token while there is none -
  // so another pass builds no new source; a browser playing HLS itself asks by
  // itself, and is given one.
  const sourcePass = session.held() && Hls.isSupported() ? 'session' : playPass;
  const sourcePassRef = useRef(sourcePass);
  sourcePassRef.current = sourcePass;
  // A source that is down - a request of it refused - or that is to be built
  // again, is built where it was once the session has answered.
  const buildRef = useRef(() => {});
  const [dropped] = useState(() => new DroppedSource(session, () => buildRef.current()));
  const uncheckedAtRef = useRef(-Infinity);

  // What this browser decodes (lib/caps.ts), sent with /play/info and with
  // every master: the probe Zap and the next-episode warm use too
  // (hooks/useDeviceCaps.ts). The synchronous answer at first - with HEVC
  // whenever isTypeSupported says so, so the first requests already get the
  // HEVC rungs - then without hvc should MediaCapabilities say the MSE
  // pipeline cannot decode it; the info and the source follow.
  const deviceCapsParam = useDeviceCaps();
  // A packaged title whose HEVC this browser claimed and then failed to
  // decode is asked for again without it (lib/playback.ts mediaFallback).
  const [hevcRefused, setHevcRefused] = useState(false);
  const capsParam = useMemo(
    () => (hevcRefused ? withoutCodec(deviceCapsParam, 'hvc') : deviceCapsParam),
    [deviceCapsParam, hevcRefused],
  );
  const capsParamRef = useRef(capsParam);
  useEffect(() => { capsParamRef.current = capsParam; }, [capsParam]);

  // playUrl points at the HLS master playlist — hls.js fetches the
  // playlists + segments from there, and stitches the segments into a
  // single seekable timeline on the <video> element.
  //
  // On the fly, the server's master.m3u8 emits a single video variant
  // matching ?q=; a packaged title's is its ladder for these caps (q=high
  // or auto) or the one rung picked (q=<name>). Changing streamQuality
  // flips the URL, which forces hls.js to tear down + reload.
  // switchQuality stashes the current position in pendingSeekRef so
  // loadedmetadata can replay it. The URL stays stable across token
  // refreshes (the stream token has a 6 h TTL).
  const playUrl = useMemo(() => {
    const pass = playPassRef.current;
    if (!sourcePass || !pass || notFound) return '';
    let url: string;
    if (extraPlayPath) {
      // An extra's master: its play_path, asked for as the title's master is.
      url = extraMasterUrl(extraPlayPath, { stream: pass, q: streamQuality, caps: capsParam, reload: reloadKey });
    } else {
      const params = new URLSearchParams({ stream: pass, q: streamQuality });
      if (capsParam) params.set('caps', capsParam);
      if (reloadKey > 0) params.set('_r', String(reloadKey));
      url = `/api/v1/items/${itemId}/play/master.m3u8?${params.toString()}`;
    }
    // eslint-disable-next-line no-console
    console.log('[playUrl] recomputed', { itemId, q: streamQuality, caps: capsParam, reload: reloadKey });
    return url;
  }, [itemId, extraPlayPath, sourcePass, streamQuality, capsParam, reloadKey, notFound]);

  // Trickplay (scrub-preview thumbnails). A title's package carries a
  // thumbnails.vtt + sprite-NNNN.jpg set; the player fetches the VTT once
  // and uses the cues to render a small sprite-cropped thumbnail above the
  // scrub-bar cursor on hover. Whenever the package has them, however the
  // title plays: packaged, or on the fly - from its package where the
  // original is retired, from the original for a browser that decodes
  // none of the package's rungs - chino-stream serves them from the
  // package all the same, so /play/info's mode says nothing of them. A
  // title not packaged yet (or one the analyzer skipped, e.g. a very
  // short video) answers 404 — an empty cue list, no preview.
  const [trickplayCues, setTrickplayCues] = useState<TrickplayCue[]>([]);
  useEffect(() => {
    // An extra has none (lib/playerMode.ts).
    if (!playPass || !calls.trickplay) return;
    const enc = encodeURIComponent(playPass);
    const url = `/api/v1/items/${itemId}/play/trickplay/thumbnails.vtt?stream=${enc}`;
    const ctrl = new AbortController();
    askAgain(() => fetch(url, { signal: ctrl.signal }))
      .then((r) => {
        // The session ended: the beat says by whom.
        if (r.status === 410) void session.check();
        return r.ok ? r.text() : '';
      })
      .then((text) => {
        if (text) setTrickplayCues(parseTrickplayVTT(text));
        else setTrickplayCues([]);
      })
      .catch(() => setTrickplayCues([]));
    return () => ctrl.abort();
  }, [itemId, playPass]);
  const trickplayBaseUrl = useMemo(() => {
    if (!playPass) return '';
    return `/api/v1/items/${itemId}/play/trickplay`;
  }, [itemId, playPass]);

  // Scrub-bar hover state. mouseX is the cursor's offset inside the
  // bar; hoveredSec is the corresponding playhead position. Both null
  // when the cursor isn't over the bar (so the preview hides).
  const seekBarRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ mouseX: number; sec: number } | null>(null);

  // Hls instance attached to videoRef. Lives as long as the player
  // mount; rebuilt when playUrl changes (token rotation forces a new
  // master URL → new playlist load). Safari has native HLS so we
  // bypass hls.js there and set v.src directly.
  const hlsRef = useRef<Hls | null>(null);
  // The level on screen, for Auto to name it ("Auto · Medium (720p)"), and
  // a rung on the fly by the name its master gives it: hls.js's
  // LEVEL_SWITCHED, which fires when the fragment playing is of another
  // level than the one before - its URI, size and NAME; where the browser
  // plays HLS itself, the picture's size. With the q of the source it is of.
  const [playingLevel, setPlayingLevel] = useState<PlayingLevel | null>(null);

  // A source still there - it rested, the player paused - keeps its picture
  // and its place over the next.
  buildRef.current = () => {
    if (hlsRef.current) {
      holdFrame();
      keepPosition();
      keepPause();
    }
    setReloadKey((k) => k + 1);
  };

  // What another pass needs of this player. What the beat says of it is set
  // further down, with the person's other devices.
  useEffect(() => {
    session.onRenew = () => {
      // hls.js takes a new pass with its next request (xhrSetup). A source
      // not built to do that - no session yet, or a browser playing HLS
      // itself - is built anew, where the film is.
      if (sourcePassRef.current !== 'session') {
        holdFrame();
        keepPosition();
        keepPause();
      }
      dropped.renewed();
    };
    return () => {
      session.onRenew = null;
      dropped.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // Attach hls.js (or Safari's native HLS) to the <video> element when
  // playUrl is ready. Tears down on unmount or playUrl change.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !playUrl) return;
    // Once the player gave up, only Try again brings a source back: a
    // token or caps change must not start a new attempt silently, with
    // no deadline left to end it.
    if (gaveUpRef.current) return;
    // The query carries the pass: not logged.
    // eslint-disable-next-line no-console
    console.log('[hls-effect] SETUP', playUrl.split('?')[0]);
    dropped.stop();
    // A new source: what it plays is not known until it says.
    sourceUpRef.current = false;
    pausedSourceRef.current = false;
    setPlayingLevel(null);
    const sourceQ = new URLSearchParams(playUrl.split('?')[1] ?? '').get('q') ?? undefined;
    qoe.source += 1;
    qoe.inflight = { video: null, audio: null };
    // Prefer hls.js (MSE-based) over native HLS — Chrome's
    // canPlayType('application/vnd.apple.mpegurl') returns "maybe"
    // but doesn't actually decode the playlist correctly. Only fall
    // back to native HLS when hls.js isn't supported AND the browser
    // reports it CAN play HLS (Safari / iOS).
    if (!Hls.isSupported()) {
      if (v.canPlayType('application/vnd.apple.mpegurl')) {
        const onResize = () => {
          setPlayingLevel(v.videoHeight > 0 ? { width: v.videoWidth, height: v.videoHeight, q: sourceQ } : null);
          if (v.videoHeight > 0) noteRendition({ height: v.videoHeight, bitrate: null });
        };
        v.addEventListener('resize', onResize);
        // How far the source got before its first frame: natively, its
        // metadata is all there is to tell (lib/qoe.ts startupPhase).
        const onMetadata = () => { qoe.clock.playlist = qoe.clock.videoAsked = true; };
        v.addEventListener('loadedmetadata', onMetadata);
        // The audio picked, once the browser lists the master's renditions -
        // and again should it enable its DEFAULT beside it afterwards.
        const audioList = (v as NativeAudioVideo).audioTracks;
        const onAudioTrack = () => selectAudio(streamAudioIdxRef.current, null);
        audioList?.addEventListener('addtrack', onAudioTrack);
        audioList?.addEventListener('change', onAudioTrack);
        // An extra's master that is not there is a media error here, with
        // no status: before the first frame it is asked for once more, to
        // tell "not there" (Trailer not available) from a failure.
        let live = true;
        const onExtraError = () => {
          if (startedRef.current) return;
          void fetch(playUrl)
            .then((r) => r.status, () => null)
            .then((s) => {
              if (live && trailerFailure(s) === 'not-found') markNotFound();
            });
        };
        if (extra) v.addEventListener('error', onExtraError);
        // A request refused is only a media error here: whether the session
        // is still there is asked.
        const onSessionError = () => void session.check();
        v.addEventListener('error', onSessionError);
        sourceRequested(qoe.clock, performance.now());
        v.src = playUrl;
        return () => {
          live = false;
          v.removeEventListener('resize', onResize);
          v.removeEventListener('loadedmetadata', onMetadata);
          v.removeEventListener('error', onExtraError);
          v.removeEventListener('error', onSessionError);
          audioList?.removeEventListener('addtrack', onAudioTrack);
          audioList?.removeEventListener('change', onAudioTrack);
          // The source going is no stall, whatever the element says of it.
          qoe.rebuffer.source();
          v.removeAttribute('src');
          v.load();
        };
      }
      // eslint-disable-next-line no-console
      console.error('[player] no HLS support: hls.js unsupported AND no native HLS');
      return;
    }
    const hls = new Hls({
      // No HLS subtitles: the sidecars are the subtitles (lib/hlsConfig.ts).
      ...HLS_BASE_CONFIG,
      // 5-minute buffer ahead of the playhead with a 500 MB memory cap.
      // Generous enough to ride out WiFi roams, brief upstream stalls,
      // or a katalog-stream pod restart without rebuffering — on a fast
      // LAN the byte cap is what bounds growth, not the time cap. The
      // tradeoff: katalog-stream transcodes segments on demand, so
      // pre-buffering 5 min worth pays the transcode cost up front. If
      // the user bails right after starting, that work is wasted (the
      // disk cache amortizes it only for re-watches).
      maxBufferLength: 300,
      maxMaxBufferLength: 600,
      maxBufferSize: 500 * 1000 * 1000,
      backBufferLength: 60,
      // Retry knobs — segments may briefly 502 if a katalog-stream pod
      // is restarting; hls.js's defaults are reasonable but bump retry
      // count slightly for our HPA fan-out.
      manifestLoadingRetryDelay: 1000,
      manifestLoadingMaxRetry: 4,
      fragLoadingRetryDelay: 1000,
      fragLoadingMaxRetry: 6,
      // A rebuilt source starts loading where the old one was (or at the
      // resume position), not at 0 - onLoadedMetadata seeks there too.
      startPosition: restorePosition(pendingSeekRef.current) ?? -1,
      // Every request goes out with the session's pass as it is now; the
      // playlists' addresses carry the one they were written with.
      xhrSetup: (xhr, url) => {
        const pass = session.pass() ?? (session.held() ? streamTokenRef.current : null);
        if (!pass) return;
        const next = withPass(url, pass);
        if (next !== url) xhr.open('GET', next, true);
      },
    });
    // On the variant the server lists first - the one it warmed - and
    // capped to the player's size from the next fragment on.
    startOnFirstVariant(hls);
    // With the audio picked: the new source's preference (selectAudio).
    hls.on(Hls.Events.MANIFEST_PARSED, () => selectAudio(streamAudioIdxRef.current, hls));
    // An extra: what its master lists is what the menus offer.
    if (extra) hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => describeExtra(data.levels, data.audioTracks));
    hls.attachMedia(v);
    // The source is loaded on the first attach only. A later one is hls.js
    // re-attaching the media itself - recoverMediaError, after a media or
    // buffer error - and it goes on from the playhead by itself; loading
    // the source again there restarted the film at the instance's start
    // position: 0:00, or wherever it had opened.
    let loadCount = 0;
    hls.on(Hls.Events.MEDIA_ATTACHED, () => {
      loadCount += 1;
      // eslint-disable-next-line no-console
      console.log('[hls] MEDIA_ATTACHED #' + loadCount + (loadCount === 1 ? ' → loadSource' : ' (media recovered)'));
      if (loadCount === 1) {
        sourceRequested(qoe.clock, performance.now());
        hls.loadSource(playUrl);
      }
    });
    hls.on(Hls.Events.MEDIA_DETACHED, () => {
      // eslint-disable-next-line no-console
      console.log('[hls] MEDIA_DETACHED');
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
      const level = hls.levels[data.level];
      setPlayingLevel(level ? { uri: level.uri, width: level.width, height: level.height, name: level.name || undefined, q: sourceQ } : null);
      if (level) noteRendition({ height: level.height || null, bitrate: level.bitrate || null });
    });
    // Playback quality (lib/qoe.ts): how far the source got before its
    // first frame, the fetches under way, and the last video segment - for
    // the bandwidth report, at most every 30 s while playing.
    hls.on(Hls.Events.LEVEL_LOADED, () => { qoe.clock.playlist = true; });
    hls.on(Hls.Events.FRAG_LOADING, (_, { frag }) => {
      const kind = segmentKind(String(frag.type), frag.sn);
      if (kind === 'audio') {
        qoe.inflight.audio = { kind, frag };
        qoe.clock.audioAsked = true;
      } else if (kind) {
        qoe.inflight.video = { kind, frag };
        if (kind === 'video') qoe.clock.videoAsked = true;
      }
    });
    hls.on(Hls.Events.FRAG_LOADED, (_, { frag }) => {
      const kind = segmentKind(String(frag.type), frag.sn);
      if (kind === 'video') qoe.clock.videoIn = true;
      if (kind === 'audio') qoe.clock.audioIn = true;
    });
    hls.on(Hls.Events.FRAG_BUFFERED, (_, { frag, stats }) => {
      if (segmentKind(String(frag.type), frag.sn) !== 'video') return;
      qoe.lastVideoLevel = frag.level;
      qoe.lastVideo = { stats, durationSec: frag.duration, rendition: renditionOf(hls, frag.level) };
      if (qoe.clock.frameAt !== null && !v.paused) {
        reportQoe('bandwidth', bandwidthPayload(hls.bandwidthEstimate, qoe.lastVideo, 'interval'));
      }
    });
    // Circuit breaker — without this, a chronic codec / MSE-append
    // error sends recoverMediaError into a hot loop that hammers
    // master.m3u8 30+ times per second. Cap at 3 attempts inside a
    // 10 s window; after that, fall back (lib/playback.ts
    // mediaFallback): a direct stream onto the transcode ladder (a
    // freshly libx264-encoded h264 stream is the safest fallback), a
    // packaged title asked for again without HEVC when the browser
    // claimed it and cannot decode it - never forced onto the ladder,
    // which would serve the same files - and a visible error where
    // there is nothing further to fall back to. Any fallback keeps the
    // position.
    let mediaRecoverCount = 0;
    let mediaRecoverFirst = 0;
    // Fatal network errors in a row, with no fragment loaded in between.
    // (It used to be "more than 3 within 10 s" - but hls.js retries a
    // request itself, with backoff, before an error turns fatal, so
    // fatal errors come more than 10 s apart and the count never got
    // past one: a stream that could not load retried forever.)
    let networkFatals = 0;
    hls.on(Hls.Events.FRAG_LOADED, () => {
      networkFatals = 0;
      streamRenewedRef.current = false;
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
      // Log every error (fatal and non-fatal) so we can see what hls.js
      // is silently retrying. The verbose channel is rate-limited by
      // browser console deduplication anyway.
      // eslint-disable-next-line no-console
      console.warn('[hls] err', data.fatal ? 'FATAL' : 'soft', data.type, data.details, data.reason || '', { frag: data.frag?.sn });
      lastStreamErrorRef.current = {
        type: String(data.type),
        details: String(data.details),
        status: (data.response as { code?: number } | undefined)?.code ?? null,
        url: (data.frag as { url?: string } | undefined)?.url || (data as { url?: string }).url || null,
      };
      const status = lastStreamErrorRef.current.status;
      // The session ended: its beat says by whom, and whether another is
      // opened and the title plays on (lib/playSession.ts DroppedSource).
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && status === 410 && refusalCode(data.networkDetails) === 'session_ended') {
        const checked = session.check();
        holdFrame();
        // Before the source goes: the element pauses as it does.
        keepPause();
        leaveSource(v, keepPosition, () => hls.destroy());
        hlsRef.current = null;
        dropped.drop(checked);
        return;
      }
      // The server could not check the session: nothing was played and it
      // has not ended. Asked again after its Retry-After; no failure, and
      // nothing steps down.
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && status === 503 && refusalCode(data.networkDetails) === 'session_unchecked') {
        uncheckedAtRef.current = performance.now();
        if (data.fatal) {
          window.setTimeout(() => {
            if (hlsRef.current !== hls) return;
            if (/^(manifest|level)/.test(String(data.details))) hls.loadSource(playUrl);
            else hls.startLoad();
          }, retryAfterMs((data.networkDetails as XMLHttpRequest | undefined)?.getResponseHeader('Retry-After')) ?? 1000);
        }
        return;
      }
      // A stream token the server refused (401 - its signing key changed,
      // or this device's clock runs behind): minted again once, and the
      // source rebuilt with it where it was, before anything steps down or
      // gives up. No new one: the player gives up, saying the server
      // didn't accept the sign-in - never to check for an app update. In a
      // session it is its pass that was refused: another one is opened.
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && status === 401 && !streamRenewedRef.current && bearerRef.current) {
        streamRenewedRef.current = true;
        if (session.held()) keepPause();
        leaveSource(v, keepPosition, () => hls.destroy());
        if (session.pass()) {
          dropped.drop(session.reopen());
          return;
        }
        reportEvent('stream_token_renew', { details: data.details });
        void renewStreamToken(bearerRef.current).then((fresh) => {
          if (fresh) {
            // A source once in a session is not built by its token.
            if (session.held() && Hls.isSupported()) setReloadKey((k) => k + 1);
            return;
          }
          giveUp(
            PLAYBACK_FAILED,
            streamFailureReason(401),
            ['stream token refused (401), and none minted again', `details: ${data.details}`, `item: ${itemId}`].join('\n'),
            String(data.type),
            String(data.details),
          );
        });
        return;
      }
      // A master playlist that is not there: no such title. Nothing to
      // retry, nothing to report.
      if (data.details === 'manifestLoadError' && (status === 400 || isNotFoundStatus(status))) {
        hls.destroy();
        markNotFound();
        return;
      }
      // A fragment that cannot be loaded - answered 404, which no retry
      // changes, or failing still once hls.js's own retries ran out - is
      // stepped off at once (lib/playback.ts networkFallback): a direct
      // stream onto the transcode ladder, as the stall watcher would once
      // the playhead stopped (Medium, transcoding forced, the same
      // notice); a rung of the ladder down to the next, saying the one it
      // left couldn't be streamed. The position is kept. Asking for the
      // same URL again only ended in "Stream unreachable".
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        const level = hls.levels[Math.max(hls.loadLevel, 0)];
        const fallback = networkFallback({
          mode: infoRef.current?.mode ?? null,
          quality: sourceQ ?? streamQualityRef.current,
          forcedTranscode: forceTranscodeRef.current,
          details: String(data.details),
          status,
          fatal: !!data.fatal,
          ladder: ladderRef.current,
          playing: level ? { uri: level.uri, width: level.width, height: level.height, name: level.name || undefined, q: sourceQ } : null,
        });
        if (fallback.kind === 'transcode') {
          const at = leaveSource(v, keepPosition, () => hls.destroy());
          reportEvent('circuit_breaker', { kind: 'network_to_transcode', fatal: !!data.fatal, httpStatus: status, lastDetails: data.details });
          setForceTranscode(true);
          setStreamQuality(fallback.quality);
          setPendingNotice({ quality: fallback.quality, why: fallback.notice, ms: 5000 });
          recordSwitch(fallback.label, 'stall', `fragment ${status ?? 'not loaded'} @ ${fmt(at)}`);
          return;
        }
        if (fallback.kind === 'step') {
          const at = leaveSource(v, keepPosition, () => hls.destroy());
          reportEvent('circuit_breaker', { kind: 'network_step_down', fatal: !!data.fatal, httpStatus: status, lastDetails: data.details, from: sourceQ ?? null, to: fallback.quality });
          setStreamQuality(fallback.quality);
          setPendingNotice({ quality: fallback.quality, why: fallback.notice, previous: fallback.previous, ms: 5000 });
          recordSwitch(fallback.label, 'stall', `fragment ${status ?? 'not loaded'} @ ${fmt(at)}`);
          return;
        }
      }
      if (!data.fatal) {
        // bufferAppendError on init or fragment is a permanent failure
        // for this src — Chrome rejects the MSE append, the segment
        // can't be played, and hls.js retries forever in the background
        // without firing fatal. Treat it as fatal-equivalent and let
        // the circuit breaker below force a transcode fallback.
        if (data.details === 'bufferAppendError' || data.details === 'bufferAppendingError') {
          // Cast to mutable so we can re-enter the fatal branch below.
          (data as { fatal?: boolean }).fatal = true;
        } else {
          return;
        }
      }
      // eslint-disable-next-line no-console
      console.error('[hls] fatal', data.type, data.details, data.reason || '', { frag: data.frag?.sn });
      // Telemetry — every fatal hls error gets reported with type,
      // details, fragment number and the failing URL. Lets us
      // correlate client-visible playback failures with chino-stream
      // 502/404 spikes (e.g. the OOMKill window).
      reportEvent('hls_fatal', {
        type: data.type,
        details: data.details,
        reason: data.reason || '',
        frag: data.frag?.sn ?? null,
        // Without its query, which carries the pass.
        url: lastStreamErrorRef.current.url?.split('?')[0] ?? null,
        httpStatus: (data.response as { code?: number } | undefined)?.code ?? null,
      });
      // The technical signature of what failed. It pre-fills the manual
      // report dialog; an automatic report is filed once, when the
      // player gives up and says so - not on every fatal error on the
      // way, which hls.js may still recover from.
      const techDetail = [
        'hls.js fatal error',
        `type: ${data.type}`,
        `details: ${data.details}`,
        data.reason ? `reason: ${data.reason}` : '',
        `frag: ${data.frag?.sn ?? 'n/a'}`,
        `item: ${itemId}`,
      ].filter(Boolean).join('\n');
      const now = performance.now();
      switch (data.type) {
        case Hls.ErrorTypes.NETWORK_ERROR:
          networkFatals += 1;
          if (networkFatals > 3) {
            reportEvent('circuit_breaker', { kind: 'network', attempts: networkFatals, lastDetails: data.details });
            // Every rung failed: the cause as a page says it
            // (lib/loadFailure.ts) - no answer, the server, busy, not
            // accepted - by the last answer's status, never a guess at
            // the viewer's connection when the server answered.
            giveUp(
              PLAYBACK_FAILED,
              streamFailureReason(lastStreamErrorRef.current?.status),
              techDetail,
              String(data.type),
              String(data.details),
            );
            return;
          }
          // A playlist that failed to load leaves startLoad nothing to
          // resume: ask for it again.
          if (/^(manifest|level)/.test(String(data.details))) {
            hls.loadSource(playUrl);
          } else {
            hls.startLoad();
          }
          break;
        case Hls.ErrorTypes.MEDIA_ERROR:
          if (now - mediaRecoverFirst > 10_000) { mediaRecoverCount = 0; mediaRecoverFirst = now; }
          mediaRecoverCount += 1;
          if (mediaRecoverCount > 3) {
            const fallback = mediaFallback({
              mode: infoRef.current?.mode ?? null,
              quality: sourceQ ?? streamQualityRef.current,
              forcedTranscode: forceTranscodeRef.current,
              caps: capsParamRef.current.split(','),
            });
            // A fallback goes on where the viewer was: the position before
            // the teardown, which sends the media back to 0:00.
            let at = 0;
            if (fallback.kind === 'give-up') hls.destroy();
            else at = leaveSource(v, keepPosition, () => hls.destroy());
            if (fallback.kind === 'drop-hevc') {
              setHevcRefused(true);
              // Back to the start's q along with it: a rung picked may not
              // be served without HEVC, and should the title not be
              // packaged for these caps, the server reads anything but
              // high as a transcode.
              if (!isLadderQuality(streamQualityRef.current)) setStreamQuality('high');
              setActionLabel(PLAYER_STATUS.otherFormat);
              reportEvent('circuit_breaker', { kind: 'media_drop_hevc', attempts: mediaRecoverCount, lastDetails: data.details });
            } else if (fallback.kind === 'transcode') {
              // Off the original onto the ladder, as a fragment that can't
              // be loaded moves it: Medium, the position kept, and the
              // notice that the original couldn't be streamed once Medium
              // is named (docs/chino, playback: when the quality changes
              // by itself).
              setForceTranscode(true);
              setStreamQuality('medium');
              setPendingNotice({ quality: 'medium', why: 'original-error', ms: 5000 });
              recordSwitch(`→ Medium (auto, ${infoRef.current?.mode ?? 'unknown'} → transcode)`, 'stall', `media errors @ ${fmt(at)}`);
              reportEvent('circuit_breaker', { kind: 'media_to_transcode', attempts: mediaRecoverCount, lastDetails: data.details });
            } else {
              reportEvent('circuit_breaker', { kind: 'media_terminal', attempts: mediaRecoverCount, lastDetails: data.details });
              giveUp(
                PLAYBACK_FAILED,
                'Playback failed — this file could not be decoded.',
                techDetail,
                String(data.type),
                String(data.details),
              );
            }
            return;
          }
          hls.recoverMediaError();
          break;
        default:
          reportEvent('circuit_breaker', { kind: 'other', type: data.type, lastDetails: data.details });
          giveUp(PLAYBACK_FAILED, 'Playback failed unexpectedly.', techDetail, String(data.type), String(data.details));
      }
    });
    hlsRef.current = hls;
    return () => {
      // eslint-disable-next-line no-console
      console.log('[hls-effect] CLEANUP', playUrl.split('?')[0]);
      // The source going is no stall, whatever the element says of it.
      qoe.rebuffer.source();
      hls.destroy();
      hlsRef.current = null;
    };
  }, [playUrl]);

  // The attempt's first frame, when the video presents it. Where the browser
  // has no frame callback, onTimeUpdate takes the playhead's first move.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !playUrl || qoe.clock.frameAt !== null || typeof v.requestVideoFrameCallback !== 'function') return;
    const id = v.requestVideoFrameCallback((now) => firstFrame(now, 'frame_callback'));
    return () => v.cancelVideoFrameCallback(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playUrl, attempt]);

  // What the server is ACTUALLY doing right now. info.mode is the
  // initial probe; once forceTranscode is set (a ?q= below High on a
  // direct stream), the server serves the transcode ladder regardless
  // of codec compatibility. The quality switcher keys off this, not
  // info.mode.
  const effectiveMode: PlayInfo['mode'] = useMemo(() => {
    if (forceTranscode) return 'transcode';
    return info?.mode ?? 'passthrough';
  }, [info?.mode, forceTranscode]);

  // A packaged title's quality menu - Auto and the rungs this client may
  // pick (lib/qualities.ts) - and the entry it is on; null for a package of
  // one rendition, and for a title that is not packaged.
  const packagedMenu = useMemo(
    () => (effectiveMode === 'packaged' ? packagedQualityMenu(info) : null),
    [effectiveMode, info],
  );
  const chosenPackaged = packagedMenu ? chosenQuality(packagedMenu, streamQuality) : null;
  // What plays, by the menu's names; on Auto the menu and the button say
  // it: "Auto · Medium (720p)".
  const playingName = useMemo(() => playingLabel(playingLevel, packagedMenu), [playingLevel, packagedMenu]);
  const onAuto = chosenPackaged?.name === AUTO;

  // The transcode ladder of a direct stream moved onto it: /play/info names
  // its rungs only for a title it says is transcoded, so it is asked once
  // more, for the q the stream moved to, and its qualities kept.
  const [movedLadder, setMovedLadder] = useState<PlayQuality[] | null>(null);
  const askedLadderRef = useRef(false);
  useEffect(() => {
    if (!forceTranscode || !token || !capsParam || !calls.title || askedLadderRef.current) return;
    if (!info || info.mode === 'transcode' || info.mode === 'packaged') return;
    askedLadderRef.current = true;
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ caps: capsParam, q: isLadderQuality(streamQuality) && streamQuality !== 'high' ? streamQuality : 'medium' });
    if (sessionPassRef.current) qs.set('stream', sessionPassRef.current);
    askAgain(() => fetch(`/api/v1/items/${itemId}/play/info?${qs.toString()}`, { signal: ctrl.signal, headers: { Authorization: `Bearer ${token}` } }))
      .then((r) => {
        if (r.status === 410) void session.check();
        return r.ok ? (r.json() as Promise<PlayInfo>) : null;
      })
      .then((j) => {
        if (j?.mode === 'transcode' && Array.isArray(j.qualities)) setMovedLadder(j.qualities);
      })
      .catch(() => { askedLadderRef.current = false; });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceTranscode, !!token, capsParam, info?.mode]);

  // The transcode ladder, each rung by the server's name for it (lib/
  // qualities.ts onTheFlyLadder): /play/info's label, "Original" for a
  // direct stream's high, or what the rung playing is called in its master;
  // an older server's high by the frame it encodes, the device's height cap
  // (its caps) counted. One row per name in the menu; null off the ladder.
  const ladder = useMemo(
    () =>
      effectiveMode === 'transcode' && info
        ? onTheFlyLadder({
            mode: info.mode,
            listed: info.mode === 'transcode' ? info.qualities : movedLadder,
            width: info.width,
            height: info.height,
            maxHeight: maxVideoHeight(capsParam),
            playing: playingLevel,
          })
        : null,
    [effectiveMode, info, movedLadder, playingLevel, capsParam],
  );
  // For hls.js's error handler, which lives as long as its source.
  const ladderRef = useRef(ladder);
  ladderRef.current = ladder;
  const chosenRung = ladder ? ladderRow(ladder, streamQuality) : null;
  // A q as the menu names it: a packaged rung by its entry, a transcode
  // rung by the ladder, else the q itself.
  const nameOfQuality = (q: Quality): string =>
    packagedMenu?.find((e) => e.name === q)?.label ??
    ladder?.find((e) => e.name === q)?.label ??
    (q === AUTO ? 'Auto' : q);
  const qualityName = chosenPackaged
    ? onAuto ? autoLabel(chosenPackaged.label, playingName) : chosenPackaged.label
    : chosenRung?.label ?? nameOfQuality(streamQuality);

  // The notice of a quality change the player made by itself, once the
  // quality it went to is named as the server names it: at once where
  // /play/info names it, else when the new source's master does (the
  // playing level's NAME), else by what plays.
  useEffect(() => {
    if (!pendingNotice) return;
    if (pendingNotice.quality !== streamQuality) {
      setPendingNotice(null);
      return;
    }
    const rung = ladder?.find((e) => e.name === pendingNotice.quality);
    const playingNow = !!playingLevel && playingLevel.q === pendingNotice.quality;
    if (rung && !rung.known && !playingNow) return;
    const label = rung?.label ?? nameOfQuality(pendingNotice.quality);
    setPendingNotice(null);
    setQualityNotice(stepDownNotice(label, pendingNotice.why, pendingNotice.previous));
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setQualityNotice(null), pendingNotice.ms);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingNotice, ladder, playingLevel, streamQuality]);

  // Stash the playhead for a source about to be rebuilt (pendingSeekRef).
  // At the very start a resume position may still be waiting there for
  // the first source; it stays.
  const keepPosition = (t = videoRef.current?.currentTime ?? 0) => {
    if (t > 0.5) pendingSeekRef.current = t;
  };

  // A rung or Auto asked for on a title /play/info no longer says is served
  // packaged (lib/playback.ts onTheFlyQuality): back to high, at the
  // position.
  useEffect(() => {
    const q = onTheFlyQuality(info?.mode, streamQuality);
    if (!q) return;
    keepPosition();
    setStreamQuality(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info?.mode, streamQuality]);
  // A position for the source playing now (a resume that arrived after
  // it loaded): applied at once when its metadata is in, else at its
  // loadedmetadata.
  const seekWhenReady = (sec: number) => {
    const v = videoRef.current;
    if (v && v.readyState >= 1) {
      const t = restorePosition(sec, v.duration);
      if (t != null) {
        try { v.currentTime = t; } catch { /* not seekable yet */ }
      }
      return;
    }
    pendingSeekRef.current = sec;
  };

  // What the player takes from /play/info - or, for an extra, from its
  // master (describeExtra): the stream's description and duration, the
  // audio to start on, and the first entry of the switch history. `caps` is
  // what the answer was asked with.
  const applyInfo = (j: PlayInfo, caps: string) => {
    setInfo(j);
    if (j.duration_ms) setApiDurationSec(j.duration_ms / 1000);
    // The audio to start on (lib/audioPick.ts startingTrack): the setting's,
    // as it was when the title started, else the file's default.
    const picked = startingTrack(j.audio_tracks ?? [], held().settings(null).audio.preferredLang);
    // Not on every answer: a later one for the same title and caps - a
    // renewed sign-in asks again - brings the facts above, and leaves the
    // audio as it is; so does any answer once the person has picked.
    const picks = answerPicksAudio(audioPickRef.current, itemId, caps);
    if (picks) audioPickRef.current = playerPicked(itemId, caps);
    if (picks && picked !== null && picked !== 0) {
      setStreamAudioIdx(picked);
    }
    // Seed the switch history with the initial pipeline so the
    // Playback info dialog has a baseline entry even before any
    // user-initiated or auto-recover switch happens - on the title's
    // first answer only. A later answer - a renewed sign-in asks again -
    // adds a line only where the title is served another way
    // (lib/switchHistory.ts).
    const served = servedLabel(j);
    const line = answerLine(servedRef.current, itemId, served);
    servedRef.current = { title: itemId, label: served };
    if (line) recordSwitch(line.label, line.reason, j.reason);
  };

  // An extra has no /play/info: the variants and the audio renditions of
  // its master describe it (lib/playerMode.ts extraInfo), the first time
  // one is parsed - the ladder it starts on, Auto. A master of the one rung
  // picked from that menu later keeps the menu.
  const extraDescribedRef = useRef(false);
  const describeExtra = (variants: readonly MasterVariant[], audio: readonly MasterAudio[]) => {
    if (!extra || extraDescribedRef.current) return;
    extraDescribedRef.current = true;
    applyInfo(extraInfo({ variants, audio, durationMs: extra.ref.duration_ms }), capsParamRef.current);
  };

  // Fetch item title + subtitles list. Not for an extra: its page read the
  // title, and it has no segments, /play/info or subtitles.
  useEffect(() => {
    if (!token || !calls.title) return;
    const ctrl = new AbortController();
    fetch(`/api/v1/items/${itemId}`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => {
        if (r.status === 400 || isNotFoundStatus(r.status)) {
          markNotFound();
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((j) => {
        if (j?.title) setTitle(j.title);
        // For episodes, remember the SxxEyy coordinates so the chrome
        // title can render "Series — S01E02 · Title" once the parent
        // series title resolves (fetched from parent_id below).
        if (j?.type === 'episode') {
          setEpisodeMeta({ season: j.season_number, episode: j.episode_number, episodeEnd: j.episodeEnd });
        } else {
          setEpisodeMeta(null);
        }
        // NOTE: we do NOT call setApiDurationSec here. The item-level
        // duration_ms comes from TMDB enrichment and is rounded up to
        // the nearest minute (24:00 instead of the actual 23:40 etc).
        // Using it would inflate effectiveDuration and misalign the
        // credits / intro overlays against the actual playable
        // window. /play/info reports the ffprobe-derived true value;
        // hls.js fills in video.duration once the manifest parses.
        // Series episodes carry a parent_id we use for /next-episode.
        if (j?.type === 'episode' && j?.parent_id) setParentSeriesId(j.parent_id);
      })
      .catch(() => undefined);

    // Segments for Skip-Intro / Skip-Credits overlays + scrub-bar ticks.
    fetch(`/api/v1/items/${itemId}/segments`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.segments)) setSegments(j.segments);
      })
      .catch(() => undefined);

    // ?caps= mirrors what playUrl sends so the pipeline /play/info
    // describes matches what /play/master.m3u8 will actually
    // dispatch. Skip the fetch entirely until capsParam is computed
    // — an empty-caps /info call falls back to DefaultCaps server-
    // side (no hvc), reports mode=transcode for HEVC items, and the
    // race against the with-caps response can stick mode=transcode
    // even though master.m3u8 ends up serving the packaged HEVC
    // stream correctly. The q goes along too: for a packaged title the
    // info describes the rung the master starts on for caps and q.
    if (!capsParam) return () => ctrl.abort();
    const infoParams = new URLSearchParams({ caps: capsParam, q: streamQualityRef.current });
    if (sessionPassRef.current) infoParams.set('stream', sessionPassRef.current);
    const infoQs = `?${infoParams.toString()}`;
    askAgain(() => fetch(`/api/v1/items/${itemId}/play/info${infoQs}`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}` },
    }))
      .then((r) => {
        if (r.status === 410) void session.check();
        return r.ok ? (r.json() as Promise<PlayInfo>) : null;
      })
      .then((j) => {
        if (j) applyInfo(j, capsParam);
      })
      .catch(() => undefined)
      .finally(() => { if (!ctrl.signal.aborted) setInfoSettled(true); });

    // Read again with the rest at every renewal of the sign-in. An answer
    // that is not a success is no list: a failed read, which keeps the list
    // read before it (lib/subtitles.ts afterSidecarRead) - never an empty
    // list that takes the subtitles out of the menu mid-film.
    fetch(`/api/v1/items/${itemId}/subtitles`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? (r.json() as Promise<SubtitlesResponse | null>).then((j) => j?.subtitles ?? []) : null))
      .then((answer) => {
        if (ctrl.signal.aborted) return;
        // Only what a web player draws (lib/trackMenus.ts webSidecars).
        const list: Subtitle[] | null = answer && webSidecars(answer);
        // Leave the choice untouched here — the merged-subs effect
        // below decides whether to apply a sidecar default, an
        // embedded track, or a user preference once both sources have
        // landed.
        setSidecars((prev) => afterSidecarRead(prev, itemId, list));
      })
      // Aborted: the effect runs again, and its read answers instead.
      .catch(() => { if (!ctrl.signal.aborted) setSidecars((prev) => afterSidecarRead(prev, itemId, null)); })
      .finally(() => { if (!ctrl.signal.aborted) setSubsSettled(true); });

    return () => ctrl.abort();
  }, [itemId, token, capsParam]);

  // Resolve the parent series title so an episode's chrome title can read
  // "Series — S01E02 · Episode". The episode payload carries the SxxEyy
  // coordinates but not the series name; fetch it via parent_id. Until it
  // lands, the title falls back to "S01E02 · Episode" (no series prefix).
  useEffect(() => {
    if (!token || !parentSeriesId) {
      setSeriesTitle('');
      return;
    }
    const ctrl = new AbortController();
    fetch(`/api/v1/items/${parentSeriesId}`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.title) setSeriesTitle(j.title);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [parentSeriesId, token]);

  // Prev / next derived purely from the sibling list, file by file: from a
  // file that holds episodes 18 and 19, next is 20 and previous 17. Memoised
  // so the chrome doesn't re-render every interval tick.
  const episodeNav = useMemo(() => {
    const { current, prev, next } = fileNeighbours(siblingEpisodes, itemId);
    const of = (en: typeof current) =>
      en ? { id: en.episode.id, title: en.episode.title, code: episodeCode(en.episode.season, en.first, en.last) } : null;
    return { current: of(current), prev: of(prev), next: of(next) };
  }, [siblingEpisodes, itemId]);

  // Composed chrome title. Movies/non-episodes show the plain title; an
  // episode shows "Series — S01E02 · Episode" (series prefix omitted until
  // the parent title resolves); an extra "Title · Extra". A file that holds
  // several episodes is named as the file, whichever of them the player was
  // opened with: "Series — S03E18–19 · <its first episode>".
  const extraTitle = extra ? extraHeading(extra.titleName, extra.ref.title) : '';
  const displayTitle = useMemo(() => {
    if (extraTitle) return extraTitle;
    if (!title) return 'Playing';
    if (!episodeMeta) return title;
    const file = episodeNav.current;
    const code = file?.code ?? episodeCode(episodeMeta.season ?? 0, episodeMeta.episode ?? 0, episodeMeta.episodeEnd);
    const name = file?.title || title;
    return seriesTitle ? `${seriesTitle} — ${code} · ${name}` : `${code} · ${name}`;
  }, [extraTitle, title, episodeMeta, seriesTitle, episodeNav]);

  // Embedded subs (from /play/info.subtitle_tracks) and sidecar subs (from
  // /subtitles) as a single list, each with the playback's pass
  // (lib/trackMenus.ts mergeSubtitles).
  const mergedSubs = useMemo<Subtitle[]>(
    () => mergeSubtitles(itemId, info?.subtitle_tracks, sidecars.list, playPass || null),
    [sidecars, info?.subtitle_tracks, itemId, playPass],
  );

  // The subtitles menu (lib/subtitles.ts, the design system's subtitles
  // pattern): "off"; the viewer's subtitle language, then the server's
  // other subtitle languages - where the server names none, the viewer's
  // own: the subtitle setting's, the audio setting's unless Original, the
  // browser's; then "more languages" with the rest of the title's tracks,
  // packaged or not. Each named by its language, then its short tags
  // ("English (CC)", "German (AI)"); two that read the same show once.
  const subEntries = useMemo(() => subtitleEntries(mergedSubs), [mergedSubs]);
  const browserLang = typeof navigator === 'undefined' ? null : navigator.languages?.[0] ?? navigator.language ?? null;
  const subMenu = useMemo(
    () =>
      subtitleMenu(subEntries, {
        preferred: tracks.subtitles.preferredLang,
        audio: tracks.audio.preferredLang,
        device: browserLang,
        serverLanguages: serverSubLangs ?? [],
        on: subChoice.on,
      }),
    [subEntries, tracks.subtitles.preferredLang, tracks.audio.preferredLang, browserLang, serverSubLangs, subChoice.on],
  );
  // The language of the audio that plays.
  const playingAudioLang = useMemo(() => {
    const tracks = info?.audio_tracks ?? [];
    return (tracks.find((t) => t.index === streamAudioIdx) ?? tracks.find((t) => t.default) ?? tracks[0])?.language;
  }, [info?.audio_tracks, streamAudioIdx]);
  // The listed subtitle that is on, which the menu marks and the button's
  // accent says, and the track the player shows: that one, else the
  // foreign-language parts in the audio's language, which follow the audio,
  // once both track lists are known.
  const listedSubId = listedOn(subMenu, subChoice.on);
  const activeSubId = subsSettled && infoSettled ? subtitleOn(subMenu, subChoice.on, playingAudioLang) : listedSubId;
  const subtitlesButton = offersSubtitles(subMenu, info?.audio_tracks?.length ?? 0);
  // The track shown, as the menu has it: a track tagged with no language
  // there takes the language of the twin it stands for (its <track
  // srclang>, the overlay's lang).
  const activeSub = useMemo<SubtitleEntry<Subtitle> | null>(
    () => (activeSubId ? [...menuEntries(subMenu), ...subMenu.parts].find((s) => s.id === activeSubId) ?? null : null),
    [subMenu, activeSubId],
  );

  // The server's subtitle languages, asked once a session: a server
  // without the route (404) has none, and no answer counts as none for
  // now. Not for an extra, which has no subtitles.
  useEffect(() => {
    if (!token || !calls.title) return;
    let live = true;
    void serverSubtitleLanguages(async () => {
      const r = await fetch('/api/v1/subtitles/languages', { headers: { Authorization: `Bearer ${token}` } });
      return { status: r.status, body: r.ok ? await r.json().catch(() => null) : null };
    }).then((langs) => {
      if (live) setServerSubLangs(langs);
    });
    return () => {
      live = false;
    };
    // Once: a renewed bearer asks nothing new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!token, calls.title]);

  // The audio menu's rows, one per /play/info track (lib/trackMenus.ts
  // audioRows).
  const audioMenu = useMemo(() => audioRows(info?.audio_tracks ?? []), [info?.audio_tracks]);
  const playingAudio = audioMenu.find((t) => t.index === streamAudioIdx);

  // The listed subtitle that comes on by itself (lib/subtitles.ts
  // autoSubtitle), decided once both track lists and the audio language are
  // known: none, unless the audio playing is in another language than the
  // subtitle language chosen in Settings - compared with the audio that
  // plays, never the preferred audio language - and then the track in it.
  // Never anything else: the file's own default flag does not count (it
  // marked German subtitles on an English film). It follows the audio - a
  // switch to another language decides again - until the viewer picks in the
  // menu: from then on the choice is theirs for this playback, a track stays
  // on whatever the audio, and an "off" stays (playerChooses). The
  // foreign-language parts are no choice: they are on where no listed
  // subtitle is (activeSubId above).
  useEffect(() => {
    if (!subsSettled || !infoSettled) return;
    const title = held();
    if (title.languages === undefined) title.languages = serverSubLangs;
    const id = autoSubtitle(subMenu, {
      audioLang: playingAudioLang,
      subtitlePref: title.settings(title.languages).subtitles.preferredLang,
    });
    // The same choice again is no change: the tracks, the PGS renderer and
    // the timing offset stay as they are.
    setSubChoice((prev) => playerChooses(prev, id));
  }, [subsSettled, infoSettled, subMenu, playingAudioLang, tracks.subtitles.preferredLang]);

  // The kept pick over what the settings chose, whenever it and the title's
  // tracks are both there, in either order (11.C56); from then on it is the
  // viewer's. One the title has no track for is left aside: the settings
  // apply and nothing of it is sent. A pick made here meanwhile stands, and
  // the tracks a start from another device names win over the kept ones.
  useEffect(() => {
    const audio = storedPicks?.audio;
    if (audio && !picksRef.current.audio && order?.wish.audio == null) {
      const idx = pickedAudio(info?.audio_tracks ?? [], audio);
      if (idx !== null) {
        picksRef.current = { ...picksRef.current, audio };
        audioPickRef.current = personPicked(audioPickRef.current);
        setStreamAudioIdx(idx);
      }
    }
    const subtitle = storedPicks?.subtitle;
    if (subtitle && !picksRef.current.subtitle && order?.wish.subtitle === undefined) {
      let id: string | null | undefined = null;
      if (subtitle.language !== 'off') {
        id = info && subsSettled && infoSettled ? pickedSubtitle(menuEntries(subMenu), subtitle) ?? undefined : undefined;
      }
      if (id !== undefined) {
        picksRef.current = { ...picksRef.current, subtitle };
        setSubChoice((prev) => viewerPicks(prev, id));
      }
    }
  }, [storedPicks, info, subsSettled, infoSettled, subMenu]);

  // The menu's old key is not read any more; drop it.
  useEffect(() => {
    try { window.localStorage.removeItem(LEGACY_SUB_LANG_KEY); } catch { /* storage off */ }
  }, []);

  // Apply active subtitle selection to the <track> mode.
  //
  // Three pitfalls this guards against:
  //   1. `TextTrack.id` does NOT reliably reflect the `<track id=…>`
  //      HTML attribute — most browsers populate TextTrack.id only
  //      when the cue file explicitly sets it, and otherwise leave it
  //      as an empty string. Iterating HTMLTrackElement gives us the
  //      attribute we actually wrote.
  //   2. We render every track on every change to mergedSubs, so
  //      whenever new tracks land (e.g. embedded subs arrive after
  //      sidecars) we must reassert the mode — otherwise newly-
  //      mounted tracks default-show themselves.
  //   3. A file places its cues itself (a line at the top, a position
  //      at the side, a size). The player draws the subtitle on in its
  //      own place (SubtitleOverlay), so the track is "hidden": its cues
  //      load and change, the browser paints none. Only while the browser
  //      shows the video itself (nativeCues: picture-in-picture, a phone's
  //      own fullscreen) is it "showing", the ::cue rule its look - and
  //      every cue is put where the overlay puts it: centred at the
  //      bottom, within 80 % of the width. In Firefox it is "showing"
  //      throughout, its cues invisible on the page, for the
  //      picture-in-picture window it may open (keepsTrackShowing).
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const shownMode: TextTrackMode = nativeCues || keepsTrackShowing() ? 'showing' : 'hidden';
    const modeFor = (trackEl: HTMLTrackElement): TextTrackMode => (trackEl.id === activeSubId ? shownMode : 'disabled');
    // Only for the browser's drawing: the overlay places the subtitle
    // itself, and reads where the file put two cues shown at once to keep
    // them in its order.
    const placeAll = (track: TextTrack) => {
      const cues = track.cues;
      if (!cues || !nativeCues) return;
      for (let i = 0; i < cues.length; i++) {
        const c = cues[i] as VTTCue;
        if (typeof c.line === 'undefined') continue;
        try {
          if (c.line !== 'auto') c.line = 'auto';
          if (!c.snapToLines) c.snapToLines = true;
          if (c.position !== 'auto') c.position = 'auto';
          if (c.size !== 80) c.size = 80;
          if (c.align !== 'center') c.align = 'center';
          if (c.vertical) c.vertical = '';
        } catch {
          /* a cue the browser does not let be moved */
        }
      }
    };
    // Each of the page's tracks placed as its cues load and change, while
    // the browser draws them.
    const placing = new Map<TextTrack, () => void>();
    const applyOwn = () => {
      const trackEls = v.querySelectorAll('track');
      for (let i = 0; i < trackEls.length; i++) {
        const trackEl = trackEls[i] as HTMLTrackElement;
        const t = trackEl.track;
        if (!t) continue;
        const mode = modeFor(trackEl);
        if (t.mode !== mode) t.mode = mode;
        placeAll(t);
        if (!placing.has(t)) {
          const place = () => placeAll(t);
          placing.set(t, place);
          t.addEventListener('cuechange', place);
          trackEl.addEventListener('load', place);
        }
      }
    };
    // Where the browser plays HLS itself (Safari without MSE), a master's
    // SUBTITLES renditions come as text tracks of their own, and it turns
    // one on by itself - a FORCED one, which WebKit gives the kind "forced":
    // they stay off, the sidecars are the subtitles. Only metadata tracks
    // (timed ID3, nothing on screen) are left be. (hls.js adds none:
    // lib/hlsConfig.ts.) True when one was on.
    const muteRenditions = () => {
      const own = new Set<TextTrack>();
      v.querySelectorAll('track').forEach((el) => own.add((el as HTMLTrackElement).track));
      let muted = false;
      for (let i = 0; i < v.textTracks.length; i++) {
        const t = v.textTracks[i];
        if (own.has(t) || t.kind === 'metadata' || t.mode === 'disabled') continue;
        t.mode = 'disabled';
        muted = true;
      }
      return muted;
    };
    // Natively, with a master's renditions there, WebKit also sorts the
    // text tracks out by itself just after one is added - the sidecar the
    // viewer picked comes out of it off - and again whenever it learns the
    // audio's language, which may be seconds later: it may turn the page's
    // own track on to "showing". So for a moment after a track is added the
    // sidecars are put back as picked whenever the tracks change, and at
    // any time a rendition that came on goes off again. While the player
    // draws the subtitle (no nativeCues) its own track is put back at any
    // time too: the page has no caption controls of the browser's, so no
    // change is the viewer's. While the browser shows the video itself, a
    // sidecar turned off later with nothing on instead - the viewer's Off
    // in the browser's own controls - is left off.
    let settleUntil = 0;
    let offTimer: number | undefined;
    const apply = () => {
      settleUntil = performance.now() + 1000;
      applyOwn();
      muteRenditions();
    };
    apply();
    const onAdd = () => apply();
    const ownMoved = () =>
      Array.from(v.querySelectorAll('track')).some((el) => {
        const trackEl = el as HTMLTrackElement;
        return !!trackEl.track && trackEl.track.mode !== modeFor(trackEl);
      });
    // The one on went off with nothing on instead.
    const wentOff = () => {
      const own = Array.from(v.querySelectorAll('track'), (el) => el as HTMLTrackElement);
      const on = own.find((el) => el.id === activeSubId);
      return on?.track?.mode === 'disabled' && own.every((el) => el.track?.mode !== 'showing');
    };
    const stirred = () => !sourceUpRef.current || performance.now() - tracksStirredRef.current < TRACKS_STIR_MS;
    const onChange = () => {
      if (muteRenditions() || performance.now() < settleUntil || (!nativeCues && ownMoved())) {
        applyOwn();
        return;
      }
      // The viewer's Off in the browser's own controls is a pick like the
      // menu's (11.C56). It goes to the account, so a track the browser
      // moved by itself must not pass for it: one that goes off as the tracks
      // are stirred is put back, and an Off counts once it has stood a moment
      // with nothing stirring - what stirs them may be said after. The
      // foreign-language parts are not listed: off there is no "off".
      if (!nativeCues || !activeSubId || subMenu.parts.some((s) => s.id === activeSubId) || !wentOff()) return;
      if (stirred()) {
        applyOwn();
        return;
      }
      const seen = tracksStirredRef.current;
      window.clearTimeout(offTimer);
      offTimer = window.setTimeout(() => {
        if (tracksStirredRef.current === seen && !stirred() && wentOff()) chooseSubRef.current(null);
      }, OFF_STANDS_MS);
    };
    v.textTracks.addEventListener('addtrack', onAdd);
    v.textTracks.addEventListener('change', onChange);
    return () => {
      window.clearTimeout(offTimer);
      v.textTracks.removeEventListener('addtrack', onAdd);
      v.textTracks.removeEventListener('change', onChange);
      placing.forEach((place, t) => t.removeEventListener('cuechange', place));
      v.querySelectorAll('track').forEach((el) => {
        const place = placing.get((el as HTMLTrackElement).track);
        if (place) el.removeEventListener('load', place);
      });
    };
  }, [activeSubId, mergedSubs, nativeCues, !!playUrl]);

  // What the text subtitle on shows, for SubtitleOverlay: the track's
  // active cues on every cuechange (and once its cues have loaded), as
  // lines without the file's styles but its italics and ruby
  // (lib/subtitleLook.ts shownLines).
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeSubId || activeSub?.picture) {
      setSubLines([]);
      return;
    }
    const trackEl = Array.from(v.querySelectorAll('track')).find((el) => el.id === activeSubId) as HTMLTrackElement | undefined;
    if (!trackEl) {
      setSubLines([]);
      return;
    }
    const tt = trackEl.track;
    const onChange = () => {
      const cues = tt.activeCues;
      const shown: { text: string; line: number | 'auto'; snapToLines: boolean; startTime: number }[] = [];
      for (let i = 0; i < (cues?.length ?? 0); i++) {
        const c = cues![i] as VTTCue;
        if (c.text) shown.push({ text: c.text, line: c.line, snapToLines: c.snapToLines, startTime: c.startTime });
      }
      const lines = shownLines(shown);
      setSubLines((prev) => (JSON.stringify(prev) === JSON.stringify(lines) ? prev : lines));
    };
    tt.addEventListener('cuechange', onChange);
    trackEl.addEventListener('load', onChange);
    onChange();
    return () => {
      tt.removeEventListener('cuechange', onChange);
      trackEl.removeEventListener('load', onChange);
      setSubLines([]);
    };
  }, [activeSubId, activeSub?.picture, mergedSubs, !!playUrl]);

  // Whether the browser shows the video itself, where the page is not seen:
  // picture-in-picture, and (Safari) its own fullscreen or picture-in-
  // picture. The text subtitle on is the browser's to draw then.
  useEffect(() => {
    const v = videoRef.current as (HTMLVideoElement & { webkitPresentationMode?: string }) | null;
    if (!v) return;
    const update = () => {
      const pip = typeof document !== 'undefined' && document.pictureInPictureElement === v;
      const mode = v.webkitPresentationMode;
      setNativeCues(pip || (!!mode && mode !== 'inline'));
    };
    const events = ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged', 'webkitbeginfullscreen', 'webkitendfullscreen'];
    events.forEach((e) => v.addEventListener(e, update));
    update();
    return () => events.forEach((e) => v.removeEventListener(e, update));
    // The <video> mounts with the stream's URL.
  }, [!!playUrl]);

  // What makes the browser move the text tracks by itself (tracksStirredRef).
  useEffect(() => {
    const v = videoRef.current as NativeAudioVideo | null;
    if (!v) return;
    const stir = () => {
      tracksStirredRef.current = performance.now();
    };
    const events = [
      'emptied', 'loadstart', 'loadedmetadata',
      'enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged', 'webkitbeginfullscreen', 'webkitendfullscreen',
    ];
    events.forEach((e) => v.addEventListener(e, stir));
    const audio = v.audioTracks as Partial<EventTarget> | undefined;
    audio?.addEventListener?.('change', stir);
    document.addEventListener('visibilitychange', stir);
    return () => {
      events.forEach((e) => v.removeEventListener(e, stir));
      audio?.removeEventListener?.('change', stir);
      document.removeEventListener('visibilitychange', stir);
    };
  }, [!!playUrl]);

  // The height the controls take at the bottom, measured as the bar mounts
  // and whenever it changes: a subtitle goes up above them while they show
  // (SubtitleOverlay's clear).
  const bottomBarObserver = useRef<ResizeObserver | null>(null);
  const bottomBarRef = useCallback((bar: HTMLDivElement | null) => {
    bottomBarObserver.current?.disconnect();
    bottomBarObserver.current = null;
    if (!bar) return;
    const measure = () => setBottomBarHeight(bar.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    bottomBarObserver.current = new ResizeObserver(measure);
    bottomBarObserver.current.observe(bar);
  }, []);

  // Apply the user-tuned cue time offset to the active track: cue.startTime /
  // endTime directly, there being no per-cue offset API on TextTrack. Applied
  // again to a track that was mounted anew (another stream pass) once its
  // cues load. Reset to 0 whenever the active track selection changes.
  useEffect(() => {
    setSubOffsetSec(0);
  }, [activeSubId]);
  useEffect(() => {
    const trackEl = Array.from(videoRef.current?.querySelectorAll('track') ?? []).find((t) => t.id === activeSubId);
    if (!trackEl) return;
    const apply = () => {
      const cues = trackEl.track?.cues;
      if (!cues) return;
      for (let i = 0; i < cues.length; i++) {
        const c = cues[i];
        let file = cueTimesRef.current.get(c);
        if (!file) {
          if (subOffsetSec === 0) continue;
          file = { start: c.startTime, end: c.endTime };
          cueTimesRef.current.set(c, file);
        }
        c.startTime = Math.max(0, file.start + subOffsetSec);
        c.endTime = Math.max(c.startTime + 0.001, file.end + subOffsetSec);
      }
    };
    apply();
    trackEl.addEventListener('load', apply);
    return () => trackEl.removeEventListener('load', apply);
  }, [subOffsetSec, activeSubId, mergedSubs, !!playUrl]);

  // PGS sidecar rendering (hooks/usePictureLayers.ts): one renderer per
  // track URL, made again when the active PGS subtitle changes. The library
  // binds to videoRef's timeupdate listener, so currentTime sync is
  // automatic. One subtitle at a time: a PGS one on is the only one.
  const activePgsSub = activeSub?.format === 'pgs' ? activeSub : null;

  // The picture and what is drawn over it: the video and the held picture
  // fitted to the title's own picture (or filled), the text subtitle laid
  // out on what shows of it, a PGS subtitle's pictures each whole on screen.
  const pictureArea = useMemo(() => pictureAreaOf(info?.pictureArea), [info?.pictureArea]);
  const picture = usePictureLayers({
    mounted: !!playUrl,
    itemId,
    videoRef,
    heldFrameRef,
    pgsCanvasRef,
    area: pictureArea,
    pgs: activePgsSub ? { id: activePgsSub.id, url: activePgsSub.url } : null,
    clear: chromeVisible ? bottomBarHeight : 0,
  });

  // A pick in the menu: that subtitle on instead of the one that was - one
  // at a time - or none for "off". A pick here is for this playback only,
  // like a switch in the audio menu: the default is what Settings says.
  // (Writing every pick back made one "Off" on a film the viewer
  // understood switch subtitles off for every foreign one after it.) Any
  // pick ends the listed subtitles that come on by themselves for this
  // playback: an "off" stays when the audio changes, and a track picked
  // stays on (lib/subtitles.ts viewerPicks). Under "off" the foreign-language
  // parts still are.
  // `byViewer` false: not a pick to keep with the title (a start's wish).
  const chooseSub = (s: Subtitle | null, byViewer = true) => {
    setSubChoice((prev) => viewerPicks(prev, s?.id ?? null));
    if (!byViewer) return;
    const entry = s ? menuEntries(subMenu).find((e) => e.id === s.id) ?? subtitleEntries([s])[0] : null;
    keepPick({ subtitle: subtitlePickOf(entry) });
  };
  chooseSubRef.current = chooseSub;
  // Sent with every save from here on, and saved at once, paused too - never
  // before the title is at its place, where the video's is not the title's.
  // Where the saved place could not be read, only past the first 30 seconds:
  // a save before would clear what the server keeps.
  const keepPick = (pick: TrackPicks) => {
    picksRef.current = { ...picksRef.current, ...pick };
    const played = resumeChecked && (videoRef.current?.currentTime ?? 0) > 30;
    if ((placeReadRef.current || played) && pendingSeekRef.current === null) void savePlace();
  };

  // Chrome reveal handling. Desktop: mousemove + keydown each
  // re-arm a 3 s hide. Mobile: pointerdown on the wrap toggles
  // chrome (a tap on the picture reveals it, the next tap there
  // hides it). The bottom + top bars catch their own clicks so taps on
  // a button don't trigger the toggle; the underlying overlay sits
  // at z-0 below them. Without the touch path mobile users had to
  // tap blind, hope the chrome appeared, then tap again on the
  // seek bar — exactly the symptom the user reported.
  // Read chromeVisible via a ref so the effect deps don't include
  // it. The previous version had [playing, chromeVisible] AND called
  // showChrome() in its body — every auto-hide flipped chromeVisible
  // false → effect re-ran → body called showChrome() → flipped it
  // true again → 3 s later, hide → loop. Controls never stayed
  // hidden. Ref-read keeps the toggle's read-of-current-value while
  // the effect itself only re-binds on `playing` changes.
  const chromeVisibleRef = useRef(chromeVisible);
  useEffect(() => { chromeVisibleRef.current = chromeVisible; }, [chromeVisible]);
  // The pointer of the last press on the player: a click on the video
  // plays or pauses only with a mouse (below).
  const lastPointerTypeRef = useRef('');
  // A double tap on the picture, on a touch screen (lib/doubleTap.ts): the
  // taps so far; the wait of a first tap for a second, and whether the
  // controls showed when it came; the place the skip started from; and the
  // mark, with the timer that takes it away.
  const tapsRef = useRef<Taps | null>(null);
  const tapWaitRef = useRef<number | null>(null);
  const tapShownRef = useRef(false);
  const skipFromRef = useRef(0);
  const [skipMark, setSkipMark] = useState<{ half: Half; seconds: number } | null>(null);
  const skipMarkTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (skipMarkTimerRef.current !== null) window.clearTimeout(skipMarkTimerRef.current);
  }, []);
  // openMenu read via ref inside the auto-hide handler so we don't
  // have to re-bind the listeners every time a menu opens. Same anti-
  // loop pattern as chromeVisibleRef.
  const openMenuRef = useRef(openMenu);
  useEffect(() => { openMenuRef.current = openMenu; }, [openMenu]);
  // The controls shown as a key or a click shows them, for another device's
  // ask.
  const showChromeRef = useRef<() => void>(() => {});
  // The press that took "from …" away (below): a tap of it leaves the
  // controls where they are.
  const tookOverRef = useRef<Event | null>(null);
  useEffect(() => {
    const showChrome = () => {
      setChromeVisible(true);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      // Don't arm a hide while a menu is open — a popover that
      // vanishes mid-pick is the most-reported UX wart on streaming
      // UIs. The menu-open effect below re-arms once the menu closes.
      if (openMenuRef.current !== null) return;
      // 3 s while playing (the picture is what's watched), 8 s while paused
      // (user might be reading the title / picking a chapter — but
      // shouldn't have to look at the bars forever).
      const hideAfter = playing ? 3000 : 8000;
      hideTimer.current = window.setTimeout(() => {
        setChromeVisible(false);
        setOpenMenu(null);
      }, hideAfter);
    };
    showChromeRef.current = showChrome;
    const el = wrapRef.current;
    if (!el) return;
    // A single tap off a control: where the controls showed it hides them,
    // else it shows them. Says whether they show after it.
    const singleTap = (shown: boolean) => {
      if (shown) {
        setChromeVisible(false);
        setOpenMenu(null);
        if (hideTimer.current) window.clearTimeout(hideTimer.current);
        return false;
      }
      showChrome();
      return true;
    };
    // The skip of a double tap, and of each further tap: a seek like any
    // other, from the place the first skip started at to the taps' sum,
    // and the mark for 0.6 seconds from this tap. As the seek bar's seek,
    // not before the title has a length.
    const skipByTaps = (taps: Taps) => {
      const v = videoRef.current;
      if (!v) return;
      if (taps.seconds === SKIP_SECONDS) skipFromRef.current = v.currentTime;
      const length = effectiveDurationRef.current;
      if (!length) return;
      v.currentTime = skipTarget(skipFromRef.current, taps.half, taps.seconds, length);
      setSkipMark({ half: taps.half, seconds: taps.seconds });
      if (skipMarkTimerRef.current !== null) window.clearTimeout(skipMarkTimerRef.current);
      skipMarkTimerRef.current = window.setTimeout(() => {
        skipMarkTimerRef.current = null;
        setSkipMark(null);
      }, FURTHER_TAP_MS);
    };
    const onPointer = (e: PointerEvent) => {
      lastPointerTypeRef.current = e.pointerType;
      // Mouse hover → just reveal (don't toggle).
      if (e.pointerType === 'mouse') { showChrome(); return; }
      // Touch / pen: if chrome already visible AND the tap is on the
      // bare backdrop (not a control), hide it. Otherwise reveal.
      const target = e.target as HTMLElement | null;
      const onControl = target?.closest('button, input, [role="slider"], [role="menu"], [data-chrome-zone]');
      if (!onControl) {
        // Tapping the bare video frame would otherwise trigger the
        // browser's built-in tap-to-pause on <video> on mobile Chrome,
        // which silently pauses playback every time the user wakes
        // the chrome. preventDefault stops that — chrome
        // visibility is handled entirely by this handler.
        e.preventDefault();
      }
      // A double tap (lib/doubleTap.ts): a tap counts on the picture itself
      // - the video, which the bars, the buttons, a menu and a card are not -
      // and not while a menu is open or a card shows.
      const counts = tapCounts({
        primary: e.isPrimary,
        onPicture: target === videoRef.current,
        menuOpen: openMenuRef.current !== null,
        cardShown: el.querySelector('[data-picture-card]') !== null,
      });
      const picture = el.getBoundingClientRect();
      const tapped = counts
        ? tap(tapsRef.current, halfAt(e.clientX, picture.left, picture.width), e.timeStamp)
        : tapElsewhere(tapsRef.current);
      tapsRef.current = tapped.taps;
      if (tapWaitRef.current !== null) {
        window.clearTimeout(tapWaitRef.current);
        tapWaitRef.current = null;
      }
      // The tap before waited for a second one, and this is not it: it was
      // a single tap, done first.
      // A tap that takes "from …" away hides nothing: it counts as if the
      // controls didn't show yet, which shows them.
      let shown = chromeVisibleRef.current && tookOverRef.current !== e;
      if (tapped.single) shown = singleTap(tapShownRef.current);
      if (!tapped.taps) {
        // A tap that doesn't count is what it was.
        if (onControl) showChrome();
        else singleTap(shown);
        return;
      }
      if (tapped.skips) {
        skipByTaps(tapped.taps);
        // The controls stay as they were; where they show, their time to
        // hide starts again.
        if (shown) showChrome();
        return;
      }
      // One tap: a single tap once the 0.3 seconds a second one may take
      // have passed.
      tapShownRef.current = shown;
      tapWaitRef.current = window.setTimeout(() => {
        tapWaitRef.current = null;
        tapsRef.current = null;
        singleTap(tapShownRef.current);
      }, SECOND_TAP_MS);
    };
    // Mouse-hover reveal. Throttled to one fire per animation frame so
    // sliding the cursor across the player doesn't run setState 60 ×
    // per second.
    let moveScheduled = false;
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (moveScheduled) return;
      moveScheduled = true;
      window.requestAnimationFrame(() => {
        moveScheduled = false;
        showChrome();
      });
    };
    // Esc closes any open menu first; otherwise just reveals chrome
    // so the user can act on a keyboard navigation prompt.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openMenuRef.current !== null) {
        setOpenMenu(null);
        e.preventDefault();
        return;
      }
      showChrome();
    };
    el.addEventListener('pointerdown', onPointer);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('keydown', onKey);
    showChrome();
    return () => {
      el.removeEventListener('pointerdown', onPointer);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('keydown', onKey);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      // A tap that still waits for a second one goes with its handlers.
      if (tapWaitRef.current !== null) {
        window.clearTimeout(tapWaitRef.current);
        tapWaitRef.current = null;
        tapsRef.current = null;
      }
    };
  }, [playing]);

  // Re-arm the auto-hide timer whenever the menu state flips. Opening
  // a menu clears any pending hide so the popover doesn't disappear
  // mid-browse; closing it re-arms the 3-/8-second countdown so the
  // chrome doesn't sit forever after the user dismisses a menu.
  useEffect(() => {
    if (openMenu !== null) {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      return;
    }
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    const hideAfter = playing ? 3000 : 8000;
    hideTimer.current = window.setTimeout(() => {
      setChromeVisible(false);
    }, hideAfter);
  }, [openMenu, playing]);

  // Document-level outside-click → closes any open menu when the
  // click lands outside the chrome zone. Bound only while a menu is
  // open so the listener doesn't sit in the document event path
  // during normal playback.
  useEffect(() => {
    if (openMenu === null) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (!target.closest('[data-chrome-zone], [role="menu"]')) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [openMenu]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Mobile auto-fullscreen: rotating to landscape on a phone-sized
  // viewport requests fullscreen on the player wrapper; rotating
  // back to portrait exits. Skipped on tablets/desktops so a
  // landscape laptop session doesn't get hijacked. The Screen
  // Orientation API is best-effort — Safari iOS doesn't dispatch
  // 'change' on the orientation object reliably, so we listen to
  // matchMedia AND the legacy 'orientationchange' event.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const apply = () => {
      // Mobile heuristic: short side ≤ ~600 CSS px (phones in either
      // orientation; tablets fall above this).
      const short = Math.min(window.innerWidth, window.innerHeight);
      if (short > 600) return;
      const isLandscape = window.innerWidth > window.innerHeight;
      const fs = document.fullscreenElement;
      if (isLandscape && !fs) {
        wrap.requestFullscreen?.().catch(() => undefined);
        // Lock to landscape if the API is available — keeps things
        // sane when the user re-rotates inside fullscreen.
        const orient = (screen as Screen & { orientation?: ScreenOrientation }).orientation as
          (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
        orient?.lock?.('landscape').catch(() => undefined);
      } else if (!isLandscape && fs === wrap) {
        document.exitFullscreen?.().catch(() => undefined);
      }
    };
    const mm = window.matchMedia('(orientation: landscape)');
    mm.addEventListener('change', apply);
    window.addEventListener('orientationchange', apply);
    // Don't auto-enter on initial mount — only on actual user
    // rotation. apply() runs only via event.
    return () => {
      mm.removeEventListener('change', apply);
      window.removeEventListener('orientationchange', apply);
    };
  }, []);

  // ---- Segment detection: which segment is the playhead inside? ----
  // displayedCurrent is in seconds; segments are in ms. Recompute on
  // every tick — the array is short (typically ≤10 segments) so this
  // costs nothing.
  // Under HLS, v.currentTime IS the wall-clock movie position — hls.js
  // maps segments to the global timeline via per-segment tfdt, whatever
  // rung or pipeline is playing.
  const displayedCurrent = current;
  const activeSegment = useMemo(() => {
    if (!segments.length) return null;
    const ms = displayedCurrent * 1000;
    return segments.find((s) => ms >= s.start_ms && ms < s.end_ms) ?? null;
  }, [segments, displayedCurrent]);
  const inIntro = activeSegment?.kind === 'intro';
  const inCredits = activeSegment?.kind === 'credits';

  // Earliest credits start — the boundary that separates a genuine
  // opening "Previously on…" recap (before the credits, near 0:00)
  // from a post-credits "Next time on…" teaser that the analyzer
  // mislabels as `recap`. null when the episode has no credits marker.
  const creditsStartMs = useMemo(() => {
    let min: number | null = null;
    for (const s of segments) {
      if (s.kind === 'credits' && (min == null || s.start_ms < min)) min = s.start_ms;
    }
    return min;
  }, [segments]);

  // Post-credits next-episode preview classification (mirrors the TV
  // client): a segment is a preview if kind==='preview' (always), OR
  // kind==='recap' that starts at/after the credits (the mislabelled
  // "next time on…" teaser). A recap before the credits keeps its
  // normal skippable behaviour.
  const isPreviewSegment = (s: { kind: string; start_ms: number } | null | undefined) => {
    if (!s) return false;
    if (s.kind === 'preview') return true;
    return s.kind === 'recap' && creditsStartMs != null && s.start_ms >= creditsStartMs;
  };
  const inPreview = isPreviewSegment(activeSegment);
  // A genuine opening recap keeps the Skip-Recap / auto-skip path; a
  // post-credits preview is explicitly excluded so it is neither
  // auto-skipped nor offered a "Skip Recap" pill.
  const inRecap = activeSegment?.kind === 'recap' && !inPreview;

  // Fetch next-episode lazily on first credits entry (or on entering a
  // post-credits preview, when credits weren't scrubbed through).
  // Don't refetch on subsequent re-entries (the user could seek
  // backwards over credits).
  useEffect(() => {
    if ((!inCredits && !inPreview) || nextEpFetched || !parentSeriesId || !token) return;
    setNextEpFetched(true);
    fetch(`/api/v1/series/${parentSeriesId}/next-episode?after=${encodeURIComponent(itemId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.next?.id) setNextEp(j.next);
      })
      .catch(() => undefined);
  }, [inCredits, inPreview, nextEpFetched, parentSeriesId, itemId, token]);

  // Sibling episode fetch — once we know we're inside a series, hit
  // /v1/series/{id}/episodes and flatten to a single ordered list so
  // prev/next navigation is a constant-time index lookup. Episodes are
  // already ordered by (season, episode) on the server side; we just
  // remove the season-bucket wrapping.
  useEffect(() => {
    if (!parentSeriesId || !token) return;
    const ctrl = new AbortController();
    fetch(`/api/v1/series/${encodeURIComponent(parentSeriesId)}/episodes`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const flat = seasonEpisodes(j);
        if (flat) setSiblingEpisodes(flat);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [parentSeriesId, token]);

  // Id of the next episode to advance to — the dedicated next-episode
  // endpoint result when available, else the sibling-list neighbour.
  // null for movies / last-in-series (previews only matter when a next
  // episode exists). Reused by both the credits auto-advance and the
  // post-credits preview card.
  const nextEpisodeId = nextEp?.id ?? episodeNav.next?.id ?? null;
  // Another episode of the series, in this player: its session goes with it.
  const goToEpisode = (id: string, binge: boolean) => {
    session.handOver();
    // replace, not assign — keep ONE /player entry in history so the
    // Back button doesn't walk through the binge chain.
    window.location.replace(toApp(episodeAddress(id, { binge, fromApp })));
  };
  const goToNextEpisode = () => {
    if (nextEpisodeId) goToEpisode(nextEpisodeId, true);
  };

  // Binge pre-warm: as soon as we know which episode is next AND we're
  // inside the credits, ping the next episode's /play/master.m3u8 from
  // THIS page. The chino-stream Master() handler runs warmTranscode in
  // a goroutine on every hit, so the segment + init are produced in
  // parallel with the user reading the "Next episode" card. By the
  // time they (or the auto-countdown) actually navigate, the new
  // PlayerPage's first fetch lands on cached files instead of waiting
  // for a fresh ffmpeg run — eliminating the "00:00 loading…" gap the
  // user reported between episodes. It asks as the next page will: q=high
  // and this device's caps (not this title's: a refused HEVC is this
  // title's), so a packaged episode warms the variant that page starts on.
  const prewarmedNextRef = useRef<string | null>(null);
  useEffect(() => {
    if (!inCredits || !nextEp || !token || !playPass) return;
    if (prewarmedNextRef.current === nextEp.id) return;
    prewarmedNextRef.current = nextEp.id;
    const params = new URLSearchParams({ stream: playPass, q: 'high' });
    if (deviceCapsParam) params.set('caps', deviceCapsParam);
    void fetch(`/api/v1/items/${encodeURIComponent(nextEp.id)}/play/master.m3u8?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined);
    reportEvent('binge_prewarm', { next_item: nextEp.id });
  }, [inCredits, nextEp, token, playPass, deviceCapsParam]);

  // Mark the item watched once playback hits the credits segment OR
  // crosses 95 % of duration (whichever fires first). Guarded by a ref
  // so the POST runs at most once per mount — re-entries via seek-
  // backwards-then-forward don't re-fire. Drives the "Watched" pill on
  // MediaCard and the next-episode substitution in Continue Watching.
  const markedWatchedRef = useRef(false);
  useEffect(() => {
    // An extra's end is not the title watched (lib/playerMode.ts).
    if (markedWatchedRef.current || !token || !itemId || !calls.watched) return;
    const dur = effectiveDuration;
    const near95 = dur > 0 && displayedCurrent / dur >= 0.95;
    if (!inCredits && !near95) return;
    // Not under another account than this tab's (lib/playerWrites.ts).
    if (!markWatched(PLAYER_WRITES, token, itemId)) return;
    markedWatchedRef.current = true;
    reportEvent('mark_watched', { at: displayedCurrent, via: inCredits ? 'credits' : 'p95' });
  }, [inCredits, displayedCurrent, effectiveDuration, token, itemId]);

  // The three countdowns below stand while the title is paused
  // (hooks/useCountdown.ts).
  const countStands = countdownStands(videoRef.current, userWantsPlayingRef.current, buffering, startPendingRef.current);

  // Auto-play-next countdown: starts when we enter credits AND have a
  // next episode AND haven't been dismissed; on 0, navigate to the next
  // episode. Resets if user seeks out of credits.
  // Gated by the binge setting — if the user turned auto-play-next off
  // (or the whole binge mode), the Next Episode card still shows but
  // without an auto-firing countdown.
  const autoNextSec = useCountdown(
    inCredits && !!nextEp && !autoNextDismissed && settings.binge.enabled && settings.binge.autoPlayNext,
    settings.binge.countdownSec,
    countStands,
    () => {
      if (nextEp) goToEpisode(nextEp.id, true);
    },
  );

  // Post-credits preview auto-advance: while inside a preview teaser AND
  // there's a next episode AND auto-play-next is on, run a countdown and
  // advance on 0. Unlike credits, the teaser keeps PLAYING under the
  // card — it's real content, not credits to skip. Cancel keeps the
  // teaser playing; auto-play-next OFF shows only a manual button (no
  // countdown).
  const previewNextSec = useCountdown(
    inPreview && !!nextEpisodeId && !previewNextDismissed && settings.binge.enabled && settings.binge.autoPlayNext,
    settings.binge.countdownSec,
    countStands,
    goToNextEpisode,
  );

  // Pre-skip-at-prepare. Mirrors chino-androidtv's `preSkippedIntro`
  // path: when the player launches with `?binge=1` (the auto-advance
  // chain set this), jump past the intro before the user ever sees
  // it. The countdown auto-skip below is the in-playback fallback for
  // cases this misses (e.g. user pauses inside the intro, segments
  // arrive after metadata). We treat the URL flag as a one-shot —
  // cleared after the first apply so segment refreshes don't re-skip.
  useEffect(() => {
    if (!bingePreSkipPendingRef.current) return;
    if (segments.length === 0) return;
    // Intro detection: a segment of kind=intro that starts in the
    // first 2 s. Filters out mid-episode intro reprises (rare but
    // they exist in some anime), which we don't want to pre-skip.
    const intro = segments.find((s) => s.kind === 'intro' && s.start_ms < 2000);
    if (!intro) {
      bingePreSkipPendingRef.current = false;
      return;
    }
    const target = intro.end_ms / 1000 + 0.25;
    const v = videoRef.current;
    if (v && isFinite(v.duration) && v.duration > 0) {
      // Video is already loaded — seek directly. Common when segments
      // arrive after loadedmetadata fires.
      try {
        v.currentTime = target;
        reportEvent('binge_pre_skip', { target, mode: 'direct' });
      } catch {
        /* SecurityError on cross-origin sources is harmless here. */
      }
    } else {
      // Not loaded yet — stash for the loadedmetadata handler.
      pendingSeekRef.current = target;
      reportEvent('binge_pre_skip', { target, mode: 'pending' });
    }
    bingePreSkipPendingRef.current = false;
  }, [segments]);

  // Binge auto-skip intro: when the playhead enters an intro segment
  // AND this is a continuation of an active series session AND the
  // user has the setting on, run a settings.binge.countdownSec count
  // and then jump to the end of the intro. Cancellable with the
  // "Watch intro" button on the overlay.
  const autoSkipIntroSec = useCountdown(
    inIntro && !autoSkipIntroDismissed && settings.binge.enabled && settings.binge.autoSkipIntro && isBingeContin,
    settings.binge.countdownSec,
    countStands,
    () => skipSegment('intro'),
  );

  // Record the binge session the first time the player actually
  // starts producing frames (not just on mount). Half-a-second
  // glances at the player shouldn't count as "watched the episode"
  // when computing the next session's binge continuation.
  const bingeRecordedRef = useRef(false);
  useEffect(() => {
    if (!playing || bingeRecordedRef.current) return;
    if (parentSeriesId) recordEpisodePlay(parentSeriesId, itemId);
    bingeRecordedRef.current = true;
  }, [playing, parentSeriesId, itemId]);

  // Skip-* handlers.
  const skipSegment = (kind: 'intro' | 'credits' | 'recap') => {
    if (!activeSegment || activeSegment.kind !== kind) return;
    const v = videoRef.current;
    if (!v) return;
    const targetSec = activeSegment.end_ms / 1000 + 0.25;
    reportEvent('skip_segment', { kind, from: displayedCurrent, to: targetSec });
    // Under HLS, v.currentTime is the canonical seek — hls.js will
    // fetch the right segments.
    v.currentTime = targetSec;
  };

  // ---- Telemetry: queue + flush ----
  // reportEvent is dependency-free (uses refs), so it can be referenced
  // from media-event handlers without re-binding the listeners every
  // render. Each event has client-side timestamp + the item context.
  // An extra reports none of these - only its trailer_play (reportTrailerPlay).
  const reportEvent = (kind: string, payload?: Record<string, unknown>) => {
    if (calls.events !== 'session') return;
    telemetryQueueRef.current.push({ ts: Date.now(), kind, itemId, payload });
  };

  // ---- Playback quality (lib/qoe.ts) ----
  // first_frame, rebuffer, bandwidth and level_switch, each within its
  // budget for the session, and what startup_timeout says of what was
  // pending. Read through refs and `qoe`: the media and hls.js handlers that
  // call these are bound once per source.
  const qoeMode = () => playMode(infoRef.current?.mode, forceTranscodeRef.current);
  const reportQoe = (kind: QoeKind, payload: Record<string, unknown> | null, ignoreGap = false) => {
    if (payload && qoe.budget.allow(kind, performance.now(), ignoreGap)) reportEvent(kind, payload);
  };
  const reportRebuffer = (stall: Record<string, unknown> | null) => {
    if (stall) reportQoe('rebuffer', { ...stall, mode: qoeMode() });
  };
  const renditionOf = (hls: Hls | null, level: number): Rendition | null => {
    const l = level >= 0 ? hls?.levels[level] : undefined;
    return l ? { height: l.height || null, bitrate: l.bitrate || null } : null;
  };
  // The level of the fragment at the playhead (or of the last video segment
  // buffered); where the browser plays HLS itself, the picture's height.
  const renditionOnScreen = (): Rendition | null => {
    const hls = hlsRef.current;
    if (hls) return renditionOf(hls, hls.currentLevel >= 0 ? hls.currentLevel : qoe.lastVideoLevel);
    const v = videoRef.current;
    return v && v.videoHeight > 0 ? { height: v.videoHeight, bitrate: null } : null;
  };
  // The fetch still loading: the video's, else the audio's.
  const loadingSegment = (): InFlight | null => {
    const loading = (f: InFlight | null) => (f && !f.frag.stats.aborted && !(f.frag.stats.loading.end > 0) ? f : null);
    return loading(qoe.inflight.video) ?? loading(qoe.inflight.audio);
  };
  const stallSegment = () => {
    const f = loadingSegment();
    return f ? { kind: f.kind, stats: f.frag.stats } : null;
  };
  // The rendition on screen changed: a level_switch, but for the first one.
  // A pick in the quality menu makes the next source's first switch manual.
  const noteRendition = (to: Rendition) => {
    const from = qoe.rendition;
    qoe.rendition = to;
    const manual = qoe.manualSource === qoe.source;
    if (manual) qoe.manualSource = -1;
    if (from && renditionChanged(from, to)) reportQoe('level_switch', levelSwitchPayload(from, to, manual, qoeMode()));
  };
  // The first frame of the attempt: measured now, reported with the play
  // mode once /play/info has answered (it nearly always has), at the latest
  // when the page goes. With it, the bandwidth the start was made on.
  const firstFrame = (at: number, via: FirstFrame['via']) => {
    if (qoe.clock.frameAt !== null) return;
    qoe.clock.frameAt = at;
    const rendition = renditionOnScreen();
    qoe.frame = { at, position: videoRef.current?.currentTime ?? 0, rendition, via };
    if (rendition && !qoe.rendition) qoe.rendition = rendition;
    const hls = hlsRef.current;
    if (hls) reportQoe('bandwidth', bandwidthPayload(hls.bandwidthEstimate, qoe.lastVideo, 'first_frame'), true);
    reportFirstFrame(false);
  };
  const reportFirstFrame = (anyway: boolean) => {
    if (!qoe.frame || qoe.frameSent || (!infoSettledRef.current && !anyway)) return;
    qoe.frameSent = true;
    reportQoe('first_frame', firstFramePayload(qoe.clock, qoe.frame, qoeMode()));
  };
  // A new attempt (Try again) starts its own clock.
  const beginAttempt = (n: number) => {
    qoe.clock = startupClock(n, performance.now(), document.visibilityState === 'visible');
    qoe.frame = null;
    qoe.frameSent = false;
    qoe.lastTime = -1;
    qoe.playingAt = null;
    qoe.rebuffer.source();
  };
  // The viewer pressing play before the first frame, autoplay refused: the
  // wait is partly theirs. (A press while it loads, autoplay allowed, is not.)
  const notePlayPressed = (v: HTMLVideoElement) => {
    if (v.paused && qoe.clock.refused && qoe.clock.frameAt === null) qoe.clock.clicked = true;
  };
  const qoeWaiting = () => {
    const v = videoRef.current;
    if (!v) return;
    qoe.playingAt = null;
    qoe.rebuffer.waiting(performance.now(), v.currentTime, v.seeking, stallSegment());
  };
  // The page goes: what is pending is reported before the last flush.
  const finishQoe = () => {
    reportFirstFrame(true);
    reportRebuffer(qoe.rebuffer.stop(performance.now(), 'exit'));
  };

  // An extra's one event: trailer_play, when it starts, to the player's
  // sink with the bearer in the header (lib/trailers.ts trailerPlayBatch).
  const trailerPlayReportedRef = useRef(false);
  const reportTrailerPlay = () => {
    if (!extra || calls.events !== 'trailer_play' || trailerPlayReportedRef.current || !token || !tabMayWrite(token)) return;
    trailerPlayReportedRef.current = true;
    const batch = trailerPlayBatch({ sessionId: sessionIdRef.current, itemId, extraId: extra.ref.id, ts: Date.now() });
    void fetch('/api/v1/play/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(batch),
      keepalive: true,
    }).catch(() => undefined);
  };

  // Auto bug-report for a playback failure the player gave up on. Goes
  // through the shared session guards in errorReporter (max 3 auto
  // reports per session, one per unique error signature), and it's
  // fire-and-forget like reportEvent — a failed submit must never affect
  // playback. Resolves with the ticket so the overlay can say it was
  // filed. Reads everything through refs and the video element because
  // it's called from the hls effect's mount-time closure.
  const filePlayerReport = (tech: string, errName: string, message: string) => {
    const v = videoRef.current;
    const positionSec = Math.floor(v?.currentTime ?? 0);
    return fileAutoReport({
      kind: 'player',
      errorName: errName,
      message,
      title: `Playback failed: ${message}`.slice(0, 120),
      description: tech,
      extraContext: {
        itemId,
        ...(extra ? { extraId: extra.ref.id } : {}),
        mode: forceTranscodeRef.current ? 'transcode' : infoRef.current?.mode ?? 'unknown',
        positionSec: String(positionSec),
        quality: streamQualityRef.current,
      },
    });
  };

  // The player gives up: the source is torn down, the overlay says what
  // happened and offers Try again, and one automatic report is filed -
  // at the moment the viewer is told, not silently while a spinner
  // still promises the film. None for a stream that is not there (a 404
  // from the server): a bad link is not a bug.
  const giveUp = (title: string, label: string, tech: string, errName: string, message: string) => {
    gaveUpRef.current = true;
    reportRebuffer(qoe.rebuffer.stop(performance.now(), 'error'));
    // Where Try again picks up: the source is about to go.
    keepPosition();
    const hls = hlsRef.current;
    if (hls) {
      hls.destroy();
      hlsRef.current = null;
    } else {
      const v = videoRef.current;
      if (v?.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
    }
    setBuffering(false);
    setFatalError({ title, label, tech });
    setReportedId(null);
    if (isNotFoundStatus(lastStreamErrorRef.current?.status)) return;
    void filePlayerReport(tech, errName, message).then((r) => {
      if (r) setReportedId(r.id);
    });
  };

  // Try again: a fresh source, a fresh deadline, at the position the
  // give-up kept. Without a stream token there is no source to rebuild
  // — reload.
  const retryPlayback = () => {
    if (!playUrl) {
      window.location.reload();
      return;
    }
    reportEvent('retry', { attempt: attempt + 1 });
    // Played without a session, because opening one failed, or resting while
    // another tab held the device: opened now, at the viewer's press.
    if (!session.pass() || session.isParked()) void session.reopen();
    beginAttempt(attempt + 1);
    gaveUpRef.current = false;
    setFatalError(null);
    setReportedId(null);
    setBuffering(true);
    setActionLabel(PLAYER_STATUS.retrying);
    userWantsPlayingRef.current = true;
    setAttempt((a) => a + 1);
    setReloadKey((k) => k + 1);
  };

  // Startup deadline: a title that shows no frame within
  // STARTUP_DEADLINE_MS of the page opening (or of Try again) gives up
  // with a message and Try again, instead of spinning forever while its
  // stream fails behind it. Counts only time
  // the page is visible: a tab opened in the background is not stuck.
  useEffect(() => {
    startedRef.current = false;
    let visibleMs = 0;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      if (document.visibilityState === 'visible') visibleMs += now - last;
      last = now;
      if (startedRef.current || notFoundRef.current) {
        window.clearInterval(id);
        return;
      }
      if (visibleMs < STARTUP_DEADLINE_MS) return;
      window.clearInterval(id);
      const err = lastStreamErrorRef.current;
      const tech = [
        `no frame within ${STARTUP_DEADLINE_MS / 1000} s`,
        `item: ${itemId}`,
        `mode: ${infoRef.current?.mode ?? 'unknown'}${forceTranscodeRef.current ? ' (forced transcode)' : ''}`,
        `quality: ${streamQualityRef.current}`,
        `caps: ${capsParamRef.current || '(none)'}`,
        err ? `last error: ${err.type} ${err.details}${err.status ? ` (HTTP ${err.status})` : ''}` : 'last error: none',
        err?.url ? `url: ${err.url.split('?')[0]}` : '',
      ].filter(Boolean).join('\n');
      // What it still waited for, and the fetch under way (lib/qoe.ts).
      const pending = loadingSegment();
      reportEvent('startup_timeout', {
        attempt,
        lastDetails: err?.details ?? null,
        status: err?.status ?? null,
        ...startupTimeoutPayload(qoe.clock, performance.now(), qoeMode(), pending && {
          kind: pending.kind,
          stats: pending.frag.stats,
          rendition: pending.kind === 'audio' ? null : renditionOf(hlsRef.current, pending.frag.level),
        }),
      });
      giveUp(
        extra ? "this trailer won't start" : "this title won't start",
        `Nothing playable came from the server within ${STARTUP_DEADLINE_MS / 1000} seconds.`,
        tech,
        'StartupTimeout',
        // hls.js's details ("fragLoadError"), not its type: the reporter
        // drops any message that reads "NetworkError" as the API being
        // unreachable, and hls.js calls the type "networkError".
        err?.details ?? 'no frame',
      );
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Unified stream-fault recovery. Called by BOTH onError (decode
  // failures) and onEnded (premature EOF when the server truncated the
  // stream).
  // Without this, the two handlers could race: onPause sets the
  // "Reconnecting…" label, onError tries to set "Skipping bad frame…",
  // onEnded tries to restart at (wall-1) — the last setState in the
  // batch wins and the others appear to have never fired. Funneling
  // both paths through one helper makes the sequencing explicit and
  // dedups rapid re-firings (we observed onError firing repeatedly
  // while a recovery was already pending, burning the recovery on a
  // stale wall position).
  //
  // The recovery rebuilds the source and seeks the new one to the
  // target (pendingSeekRef) — the old version set a stream offset the
  // HLS URL no longer carried, so nothing happened. Reads
  // `apiDurationSec` through a ref because it's called from
  // useEffect-installed handlers whose closures capture mount-time
  // state.
  const lastFaultRef = useRef<{ at: number; target: number }>({ at: 0, target: -1 });
  const recoverFault = (
    reason: 'decode_error' | 'premature_eof',
    detail?: Record<string, unknown>,
  ) => {
    const v = videoRef.current;
    if (!v) return;
    const now = Date.now();
    if (now - lastFaultRef.current.at < 2000) {
      reportEvent('fault_dedup', { reason, ...detail });
      // eslint-disable-next-line no-console
      console.log(`[player] fault_dedup: ${reason}`);
      return;
    }
    // Pick the best duration ceiling we have. apiDur (catalog/ffprobe)
    // is preferred but a real decode error can fire mid-playback before
    // it's populated (today: 2026-05-30 09:18 UTC, item def80e8e — the
    // catalog probe hadn't returned a duration when the decode error
    // hit, so fault recovery was aborting with fault_no_apidur and the
    // user got stuck stalling). Falling back to the browser's reported
    // video.duration covers that case; only as a last resort do we
    // recover with no ceiling at all (small jump distances make this
    // safe — at worst we land past EOS and the natural end-of-stream
    // teardown kicks in).
    let ceiling = apiDurationSecRef.current;
    if (ceiling <= 0 && Number.isFinite(v.duration) && v.duration > 0) {
      ceiling = v.duration;
      reportEvent('fault_apidur_fallback', { reason, source: 'video.duration', ceiling });
    } else if (ceiling <= 0) {
      reportEvent('fault_apidur_fallback', { reason, source: 'none', ceiling: 0 });
    }
    const wall = v.currentTime || 0;
    // decode_error → skip 1 s past the bad frame.
    // premature_eof → restart at wall - 1 s (small overlap so the
    // new stream catches the next keyframe).
    const targetRaw = reason === 'decode_error'
      ? Math.floor(wall) + 1
      : Math.max(0, Math.floor(wall) - 1);
    const target = ceiling > 0 ? Math.min(targetRaw, Math.floor(ceiling) - 2) : targetRaw;
    const last = lastFaultRef.current.target;
    if (target <= last) {
      // Would jump backwards or to the same position — that means we
      // already recovered to here. Don't loop.
      reportEvent('fault_skip', { reason, wall, target, last });
      // eslint-disable-next-line no-console
      console.log(`[player] fault_skip: ${reason} target=${target} <= last=${last}`);
      return;
    }
    lastFaultRef.current = { at: now, target };
    setBuffering(true);
    setActionLabel(reason === 'decode_error' ? PLAYER_STATUS.skipping : PLAYER_STATUS.reconnecting);
    reportEvent('fault_recover', { reason, wall, target, ...detail });
    // eslint-disable-next-line no-console
    console.log(`[player] fault_recover: ${reason} wall=${wall.toFixed(2)} → t=${target}`);
    pendingSeekRef.current = target;
    setReloadKey((k) => k + 1);
  };

  const flushTelemetry = (final = false) => {
    const q = telemetryQueueRef.current;
    // Nothing under another account than this tab's (lib/tabAccount.ts).
    if (!q.length || !token || !tabMayWrite(token)) return;
    const events = q.splice(0, q.length);
    const body = JSON.stringify({ sessionId: sessionIdRef.current, events });
    // Use `sendBeacon` on pagehide so the request actually leaves the
    // browser; regular fetch is unreliable during unload. sendBeacon
    // cannot set custom headers, so the request carries the stream token
    // in the query string — never the bearer, which would land in access
    // logs. Without a stream token, the keepalive fetch below sends the
    // bearer as a header instead.
    const beaconToken = streamTokenRef.current;
    if (final && navigator.sendBeacon && beaconToken) {
      const url = `/api/v1/play/events?stream=${encodeURIComponent(beaconToken)}`;
      const ok = navigator.sendBeacon(
        url,
        new Blob([body], { type: 'application/json' }),
      );
      if (!ok) {
        // sendBeacon can refuse if it would push past the user-agent
        // quota; put the events back so the next mount can retry.
        telemetryQueueRef.current.unshift(...events);
      }
      return;
    }
    fetch(`/api/v1/play/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body,
      keepalive: true,
    }).catch(() => {
      telemetryQueueRef.current.unshift(...events);
    });
  };

  // Playback quality: the page hidden before the first frame makes the start
  // one nobody watched, and ends a stall; the page going reports what is
  // pending. Before the telemetry effect below: its pagehide listener and
  // its cleanup flush, and these come first.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') return;
      if (qoe.clock.frameAt === null) qoe.clock.hidden = true;
      reportRebuffer(qoe.rebuffer.stop(performance.now(), 'hidden'));
    };
    const onHide = () => finishQoe();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
      finishQoe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (calls.events !== 'session') return;
    reportEvent('mount', { ua: navigator.userAgent });
    const id = window.setInterval(() => flushTelemetry(false), 30_000);
    const onHide = () => flushTelemetry(true);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('pagehide', onHide);
      flushTelemetry(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Mobile-tab-resume handler. The browser freezes a backgrounded tab
  // on Android/iOS; the segments hls.js was streaming through expire
  // out of chino-stream's on-demand cache, the MSE buffer is stale,
  // and resuming "from where we were" usually just spinners forever.
  // On visibility-becomes-visible after >15 s hidden:
  //   1. Stash the wall-clock playhead in pendingSeekRef so the new
  //      pipeline's loadedmetadata seeks back to where the user left
  //      off (instead of restarting at 0).
  //   2. Bump reloadKey → playUrl changes → the hls.js useEffect tears
  //      down + rebuilds with a fresh master.m3u8 + init + segment 0.
  // The 15 s threshold filters out short Tab Switcher previews — the
  // user shouldn't see the player reload just for flipping to chrome's
  // tab list and back.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        // A pause just before it is the browser's too.
        hiddenAtRef.current = hiddenAt;
        const el = videoRef.current;
        if (el && hiddenAt - pausedAtRef.current <= BROWSER_PAUSE_MS && !inPictureInPicture(el)) {
          browserPausedRef.current = true;
          // Taken for the person's by then: the wish comes back, and the wait.
          if (pausedByElementRef.current) {
            pausedByElementRef.current = false;
            userWantsPlayingRef.current = true;
            setBuffering(true);
            setActionLabel(PLAYER_STATUS.reconnecting);
          }
        }
        return;
      }
      if (hiddenAt === 0) return;
      const hiddenMs = Date.now() - hiddenAt;
      hiddenAt = 0;
      // Back again, what the browser paused and nobody started is paused:
      // cleared here, or once this return's rebuild has read it (reload).
      if (hiddenMs < 15_000) {
        browserPausedRef.current = false;
        return;
      }
      const v = videoRef.current;
      if (!v) return;
      const wall = v.currentTime || 0;
      if (wall > 1) pendingSeekRef.current = wall;
      // eslint-disable-next-line no-console
      console.log(`[player] tab-resume reload after ${(hiddenMs/1000).toFixed(1)}s @ wall=${wall.toFixed(1)}`);
      reportEvent('tab_resume_reload', { hiddenMs, wall });
      // In a session, once it is known to be alive - a computer that slept
      // has none left, and another is opened before anything is asked - or
      // after a few seconds without an answer. A player resting without one
      // keeps its source until it plays (dropped).
      const reload = () => {
        if (session.isParked()) dropped.later();
        else {
          keepPause();
          setReloadKey((k) => k + 1);
        }
        browserPausedRef.current = false;
      };
      if (session.isParked() || !session.pass()) reload();
      else {
        const waited = new Promise((done) => window.setTimeout(done, RESUME_WAIT_MS));
        void Promise.race([session.check(), waited]).then(reload);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // ---- Resume: fetch last saved position, auto-seek ----
  //
  // Always resume if there's a usable saved position. Callers that
  // want a clean start pass ?startover=1 (DetailPage "Start over")
  // or ?binge=1 (auto-advance to the next episode — the user just
  // watched the previous one to credits, so any old partial progress
  // on this id is stale and would jump them mid-stream). Positions
  // ≤ 30 s in or within the last 60 s of the runtime are treated as
  // "effectively at start / done" and ignored.
  //
  // After we consume those flags ONCE, strip them from the URL via
  // history.replaceState. Mobile browsers suspend a backgrounded tab
  // and re-execute the page when the user comes back; without this
  // cleanup, a ?binge=1 from a prior auto-advance would survive the
  // tab resume and slam the saved position back to 0. The replace
  // keeps the same /player/<id> path so React-router state doesn't
  // care.
  //
  // An extra starts at 0, always: it has no progress (lib/playerMode.ts).
  //
  // Where the title begins at a place said beforehand (?resume, a start from
  // another device) the kept pick is still to be read (11.C56).
  const readProgress = (signal?: AbortSignal) =>
    fetch(`/api/v1/items/${itemId}/progress`, { signal, headers: { Authorization: `Bearer ${token}` } });
  const readStoredPicks = () => {
    if (picksAskedRef.current) return;
    picksAskedRef.current = true;
    readProgress()
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => takeStoredPicks(readTrackPicks(j?.tracks)))
      .catch(() => undefined);
  };
  useEffect(() => {
    if (token && calls.progress && beginAt !== null) readStoredPicks();
    // Once, as the player mounts with a bearer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!token]);
  useEffect(() => {
    if (!token || resumeChecked || !calls.progress) return;
    const ctrl = new AbortController();
    const qp = new URLSearchParams(window.location.search);
    const startover = qp.get('startover') === '1' || qp.get('binge') === '1';
    const hadOneShotFlag = qp.has('startover') || qp.has('binge') || qp.has('resume') || qp.has('autoresume') || qp.has(OPENED_PARAM);
    // Explicit ?resume=<sec> handoff (used by the Zap pager's
    // expand-to-fullplayer button). Honour the caller's exact playhead
    // and skip the server-progress fetch entirely — the user just
    // watched up to this second inside the zap card and expects to
    // keep going from here, not from wherever they last paused this
    // title days ago. No resume of the title, so its kept pick stays out
    // of this play (zap=1, lib/playerBack.ts; 11.C56).
    const fromZap = qp.get('zap') === '1';
    const resumeParamRaw = qp.get('resume') ?? qp.get('autoresume');
    const resumeParam = resumeParamRaw != null ? Number(resumeParamRaw) : NaN;
    if (Number.isFinite(resumeParam) && resumeParam > 1) {
      seekWhenReady(resumeParam);
      if (!fromZap) readStoredPicks();
      placeReadRef.current = true;
      setResumeChecked(true);
      if (hadOneShotFlag) {
        try {
          window.history.replaceState(null, '', window.location.pathname);
        } catch {
          // SecurityError on cross-origin / sandboxed frames is harmless here.
        }
      }
      return;
    }
    let answered = false;
    readProgress(ctrl.signal)
      .then((r) => {
        answered = r.ok || r.status === 404;
        return r.ok ? r.json() : null;
      })
      .then((j) => {
        if (ctrl.signal.aborted) return;
        if (answered) placeReadRef.current = true;
        // Resumed or started over, the title's pick applies; the next
        // episode of a run (binge) is neither, nor is Zap's expand.
        if (qp.get('binge') !== '1' && !fromZap) takeStoredPicks(readTrackPicks(j?.tracks));
        const pos = typeof j?.position_sec === 'number' ? j.position_sec : 0;
        const total = apiDurationSecRef.current;
        if (startover || pos <= 30 || (total > 0 && pos >= total - 60)) {
          return;
        }
        // Now if the source is already loaded (the position came after
        // it), else at its loadedmetadata.
        seekWhenReady(pos);
      })
      .catch(() => undefined)
      .finally(() => {
        // Aborted: the effect runs again, and its read answers instead. Done
        // here would strip the flags and end that read too.
        if (ctrl.signal.aborted) return;
        setResumeChecked(true);
        if (hadOneShotFlag) {
          try {
            window.history.replaceState(null, '', window.location.pathname);
          } catch {
            // SecurityError on cross-origin / sandboxed frames is harmless here.
          }
        }
      });
    return () => ctrl.abort();
  }, [token, itemId, resumeChecked]);

  // Throttled save every 10s while we're actually playing. Under HLS
  // currentTime is the position in the title, whatever the rung. Not for
  // an extra: nothing of it goes to Continue watching.
  // What every save says of its play session: a title moved to another device
  // keeps no place from here, and the player goes.
  const named = (done?: () => void) => ({
    session: session.id(),
    tracks: sentPicks(),
    heard: (moved: boolean) => {
      if (moved) session.moved();
      done?.();
    },
  });
  // The place now, for another device: done once it is saved, or has had its
  // second. Nothing before the title has played or been placed.
  const savePlace = (): Promise<void> => {
    const v = videoRef.current;
    const pos = Math.floor(v?.currentTime || 0);
    const total = Math.floor(effectiveDurationRef.current || 0);
    if (!token || !calls.progress || handedRef.current || !startedRef.current || pos <= 0) return Promise.resolve();
    return new Promise((done) => {
      if (!saveProgress(PLAYER_WRITES, token, itemId, pos, total, named(done))) done();
      window.setTimeout(done, SAVE_WAIT_MS);
    });
  };
  useEffect(() => {
    if (!token || !calls.progress) return;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.paused || v.ended || handedRef.current) return;
      const pos = Math.floor(v.currentTime || 0);
      const total = Math.floor(effectiveDuration);
      if (pos <= 0) return;
      // Not under another account than this tab's (lib/playerWrites.ts).
      saveProgress(PLAYER_WRITES, token, itemId, pos, total, named());
    }, 10_000);
    return () => window.clearInterval(id);
  }, [token, itemId, effectiveDuration]);

  // ---- Hard-stall watcher: video says "playing" but currentTime stays put ----
  // Every 2 s; after 8 s without forward progress while playing, recover
  // as lib/playback.ts stallAction says. A packaged title (served packaged
  // whatever ?q= says) is retried in place - nudged where it stands, or its
  // loading restarted there - and rebuilt only when that keeps failing, at
  // the same quality (Auto, or the rung picked), never as a forced
  // transcode. A transcode is retried in place the same way, then steps
  // down a rung, with the notice three stalls in 30 s give (and the same
  // cool-down after it); on its last rung it is rebuilt there. A
  // direct stream moves onto the transcode ladder at Medium. Whatever is
  // rebuilt goes back to where it was: the old watcher recorded the
  // position in an offset nothing applied, so a stalled film restarted
  // at 0:00 - at q=medium the server ignored. Reads everything through
  // refs: the interval lives for the whole mount.
  useEffect(() => {
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.paused || v.ended || !v.duration) return;
      const now = performance.now();
      const s = stallWatchRef.current;
      if (Math.abs(v.currentTime - s.lastT) > 0.05) {
        s.lastT = v.currentTime;
        s.lastChange = now;
        s.tries = 0;
        if (reconnectingRef.current) setReconnecting(false);
        return;
      }
      if (s.lastChange === 0) {
        s.lastChange = now;
        return;
      }
      if (now - s.lastChange <= 8000) return;
      // The server is not checking sessions just now: no stall of the stream.
      if (now - uncheckedAtRef.current < 8000) {
        s.lastChange = now;
        return;
      }
      // A session that ended shows as a stall where nothing else says so.
      void session.check();
      // A stall mid-play nothing said waiting for began when the playhead
      // last moved (lib/qoe.ts).
      qoe.rebuffer.stuck(s.lastChange, v.currentTime, stallSegment());
      s.lastChange = now; // look again in another 8 s
      const mode = infoRef.current?.mode ?? null;
      const hls = hlsRef.current;
      const action = stallAction({
        mode,
        quality: streamQualityRef.current,
        forcedTranscode: forceTranscodeRef.current,
        positionSec: v.currentTime,
        bufferedAheadSec: bufferedAheadOf(v),
        loading: hls ? hls.loadingEnabled : true,
        tries: s.tries,
        ladder: ladderRef.current,
      });
      setReconnecting(true);
      reportEvent('stall_recover', {
        position: v.currentTime,
        quality: streamQualityRef.current,
        fromMode: mode ?? 'unknown',
        action: action.kind,
      });
      switch (action.kind) {
        case 'wait':
          return;
        case 'resume-loading':
          s.tries += 1;
          hls?.startLoad(action.at);
          return;
        case 'nudge':
          s.tries += 1;
          try { v.currentTime = action.at; } catch { /* not seekable yet */ }
          return;
        case 'reload':
          s.tries = 0;
          if (action.at > 0.5) pendingSeekRef.current = action.at;
          if (action.forceTranscode !== forceTranscodeRef.current) setForceTranscode(action.forceTranscode);
          if (action.quality !== streamQualityRef.current) setStreamQuality(action.quality);
          setReloadKey((k) => k + 1);
          if (action.notice) setPendingNotice({ quality: action.quality, why: action.notice, ms: 5000 });
          // A step down by the watcher holds off the three-stalls one, as
          // its own step down does (onStall).
          if (action.notice === 'step') lastAutoDowngradeAtRef.current = now;
          recordSwitch(action.label, 'stall', `8s no progress @ ${fmt(action.at)}`);
      }
    }, 2000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A start that takes longer than 5 s on a stream the server converts
  // for this browser as it plays (an HEVC source without a GPU, a busy
  // encoder) says so, that it isn't stuck: "Converting the video for this
  // browser…". Cleared once the player plays.
  useEffect(() => {
    if (!buffering || duration > 0) return;
    if (effectiveMode !== 'transcode') return;
    const t = window.setTimeout(() => {
      setActionLabel(PLAYER_STATUS.converting);
    }, 5_000);
    return () => window.clearTimeout(t);
  }, [buffering, duration, effectiveMode]);

  // Auto-downgrade: if the stream stalls (`waiting` fires) three times
  // within ~30 seconds, step down (lib/playback.ts downgradeStep): the
  // transcode ladder a rung, a direct stream onto the ladder at Medium.
  // A packaged title is not stepped down here: on Auto hls.js steps down by
  // itself, and a rung picked stays picked. The position is kept.
  const onStall = () => {
    if (!info) return;
    const now = performance.now();
    const v = videoRef.current;
    // Filter out "buffer refill" waiting events — if currentTime
    // advanced since the previous waiting, the player IS making
    // progress and this isn't a real stall. Only count waitings that
    // fire WHILE currentTime is genuinely stuck (frequent in headless
    // / software-decode environments where the browser re-buffers
    // between frames). Without this guard the player downgraded
    // quality every ~5 min on normal playback jitter.
    const ct = v?.currentTime ?? 0;
    const prevCt = lastWaitingCtRef.current;
    lastWaitingCtRef.current = ct;
    if (prevCt >= 0 && ct > prevCt + 0.5) {
      // Time advanced — this waiting was a transient refill, ignore.
      return;
    }
    // Cool-down after the previous auto-downgrade so we don't cascade
    // high → medium → low in one burst before the new quality's
    // buffer has had a chance to stabilise.
    if (now - lastAutoDowngradeAtRef.current < 120_000) return;
    const s = stallCountRef.current;
    if (now - s.firstAt > 30_000) {
      s.count = 1;
      s.firstAt = now;
    } else {
      s.count += 1;
    }
    if (s.count < 3) return;
    s.count = 0;
    s.firstAt = 0;
    const step = downgradeStep({ mode: info.mode, quality: streamQuality, forcedTranscode: forceTranscode, ladder });
    if (!step) return;
    lastAutoDowngradeAtRef.current = now;
    const wallTime = v?.currentTime ?? 0;
    keepPosition();
    const onto = step.forceTranscode && !forceTranscode;
    reportEvent('quality_switch', {
      from: onto ? info.mode : streamQuality,
      to: step.quality,
      manual: false,
      reason: 'bandwidth',
    });
    recordSwitch(
      onto ? `→ ${nameOfQuality(step.quality)} (auto, ${info.mode} → transcode)` : `→ ${nameOfQuality(step.quality)}`,
      'auto',
      `3 stalls in 30s @ ${fmt(wallTime)}`,
    );
    if (onto) setForceTranscode(true);
    setStreamQuality(step.quality);
    setPendingNotice({ quality: step.quality, why: step.why, ms: 4000 });
  };

  // Verbose diagnostics. Attaches every standard HTMLMediaElement event,
  // a MediaError decoder, a PerformanceObserver for /api/v1/items/<id>/play
  // requests, and a 2-second state poller so silent stalls (no event fired)
  // are still visible. Toggle via ?debug=0 to suppress.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (new URLSearchParams(window.location.search).get('debug') === '0') return;

    const t0 = performance.now();
    const stamp = () => ((performance.now() - t0) / 1000).toFixed(2) + 's';
    const NS = readyStateName;
    const NN = networkStateName;
    const ERR = mediaErrorName;

    const snapshot = (label: string) => {
      const e = v.error;
      // eslint-disable-next-line no-console
      console.log(
        `[player ${stamp()}] ${label}`,
        {
          src: v.currentSrc.split('?')[0] || v.src.split('?')[0],
          ready: NS(v.readyState),
          net: NN(v.networkState),
          paused: v.paused,
          ended: v.ended,
          seeking: v.seeking,
          t: v.currentTime.toFixed(2),
          duration: isFinite(v.duration) ? v.duration.toFixed(2) : v.duration,
          buffered: bufferedRanges(v),
          dims: v.videoWidth + 'x' + v.videoHeight,
          vol: v.volume.toFixed(2),
          muted: v.muted,
          err: e ? { code: ERR(e.code), msg: e.message || '(no message)' } : null,
          tracks: { audio: (v as unknown as { audioTracks?: { length: number } }).audioTracks?.length ?? 'n/a', text: v.textTracks?.length ?? 0 },
        },
      );
    };

    const events: (keyof HTMLMediaElementEventMap)[] = [
      'loadstart', 'durationchange', 'loadedmetadata', 'loadeddata',
      'canplay', 'canplaythrough', 'play', 'playing', 'pause', 'ended',
      'waiting', 'stalled', 'suspend', 'abort', 'emptied', 'error',
      'ratechange', 'volumechange', 'seeking', 'seeked', 'progress',
      'resize',
    ];
    const handlers: Array<[keyof HTMLMediaElementEventMap, EventListener]> = [];
    for (const ev of events) {
      // `progress` fires constantly while bytes arrive — log only every 5th hit.
      let count = 0;
      const handler: EventListener = () => {
        if (ev === 'progress' && ++count % 5 !== 0) return;
        snapshot(ev);
      };
      v.addEventListener(ev, handler);
      handlers.push([ev, handler]);
    }

    // Decode + surface MediaError separately — the `error` event handler above
    // already snapshots, but a dedicated decode line is easier to grep for.
    //
    // PIPELINE_ERROR_DECODE (code 3) on AAC packets is a chronic
    // Chromium issue with normal-size frames our ffmpeg flags can't
    // appease. Retrying from the same wall position would just hit
    // the same packet and loop. Skip 1 s forward so the next
    // transcode starts past the broken frame — user sees a tiny
    // audio glitch instead of a stuck video.
    const onError = () => {
      const e = v.error;
      if (!e) return;
      // eslint-disable-next-line no-console
      console.error(
        `[player ${stamp()}] MediaError ${ERR(e.code)} (code=${e.code}):`,
        e.message || '(no message provided by browser)',
      );
      reportEvent('media_error', {
        code: e.code, name: ERR(e.code), message: e.message,
        t: v.currentTime, q: streamQualityRef.current,
      });
      if (e.code === 3) {
        recoverFault('decode_error', { msg: e.message });
      }
    };
    v.addEventListener('error', onError);

    // Catch sub-resource failures the browser issued for <video src> (range
    // requests, retries, subtitle fetches).
    let perfObserver: PerformanceObserver | null = null;
    if ('PerformanceObserver' in window) {
      try {
        perfObserver = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (!e.name.includes('/api/v1/items/') && !e.name.includes('/api/v1/subtitles/')) continue;
            const r = e as PerformanceResourceTiming;
            // eslint-disable-next-line no-console
            console.log(
              `[player ${stamp()}] net`,
              {
                url: r.name.split('?')[0],
                size: r.transferSize,
                dur: r.duration.toFixed(0) + 'ms',
                type: r.initiatorType,
              },
            );
          }
        });
        perfObserver.observe({ type: 'resource', buffered: true });
      } catch {
        // PerformanceObserver may not support 'resource' on every browser.
      }
    }

    // 2s state poll so we catch "stays black, no events fire" cases. Stops
    // polling once we're actively playing AND have a decoded frame.
    let lastSnapshot = '';
    const poll = window.setInterval(() => {
      const key = `${v.readyState}|${v.networkState}|${v.paused}|${v.videoWidth}|${v.currentTime.toFixed(0)}|${v.error?.code ?? '_'}`;
      if (key === lastSnapshot) return;
      lastSnapshot = key;
      snapshot('poll');
    }, 2000);

    snapshot('mount');
    return () => {
      for (const [ev, h] of handlers) v.removeEventListener(ev, h);
      v.removeEventListener('error', onError);
      perfObserver?.disconnect();
      window.clearInterval(poll);
    };
  }, []);

  // Belt-and-braces autoplay. The bare `autoPlay` attribute often loses the
  // gesture chain across `window.location.assign` — try unmuted first, fall
  // back to muted on rejection, and finally surface a "click to start"
  // overlay if even muted autoplay is denied.
  const tryAutoplay = () => {
    const v = videoRef.current;
    if (!v) return;
    // A film the viewer muted stays muted, also in a source built again.
    const byViewer = v.muted && !playerMutedRef.current;
    if (!byViewer) v.muted = false;
    const p = v.play();
    if (!p || typeof p.then !== 'function') return;
    p.catch(() => {
      v.muted = true;
      if (!byViewer) setPlayerMuted(true);
      v.play().catch(() => {
        setStartPending(true);
        if (qoe.clock.frameAt === null) qoe.clock.refused = true;
      });
    });
  };

  // "unmute": the sound back, in the press, playing on.
  const startUnmuted = () => {
    const v = videoRef.current;
    if (!v) return;
    notePlayPressed(v);
    v.muted = false;
    setPlayerMuted(false);
    userWantsPlayingRef.current = true;
    v.play().catch(() => undefined);
  };

  // Keyboard: space=play/pause, F=fullscreen, M=mute, arrows=seek/volume.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const v = videoRef.current;
      if (!v) return;
      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          userTogglePlay();
          break;
        case 'f':
          toggleFullscreen();
          break;
        case 'm':
          v.muted = !v.muted;
          break;
        case 'ArrowRight':
          v.currentTime = Math.min(v.duration || 0, v.currentTime + 10);
          break;
        case 'ArrowLeft':
          v.currentTime = Math.max(0, v.currentTime - 10);
          break;
        case 'ArrowUp':
          v.volume = Math.min(1, v.volume + 0.1);
          break;
        case 'ArrowDown':
          v.volume = Math.max(0, v.volume - 0.1);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Escape closes an extra, as its end does - once nothing is open over it:
  // a menu (the chrome's Escape closes that first), the Playback info, the
  // bug report.
  useEffect(() => {
    if (!extra) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || openMenu !== null || infoOpen || bugDialogOpen) return;
      goBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openMenu, infoOpen, bugDialogOpen]);

  // fullscreen, exit fullscreen and the F key (11.C55, lib/fullscreen.ts):
  // the page's full screen where the browser has one; the video's own where
  // only the video can go full screen - under the system's controls, where
  // the browser draws the text subtitle (nativeCues) and a picture subtitle
  // doesn't show; nothing where the browser has neither, and no button.
  const fullscreenOffered =
    fullscreenWay(Element.prototype, HTMLVideoElement.prototype as FullscreenVideo) !== 'none';
  const toggleFullscreen = () => {
    pressFullscreen(wrapRef.current, videoRef.current as FullscreenVideo | null, document);
  };

  const fmt = clockTime;

  // Under HLS every mode seeks the same way: currentTime is the position
  // in the title and hls.js fetches the segments there. (The transcode
  // branch here used to set a stream offset the URL no longer carried
  // and send currentTime to 0 - a seek on the transcode ladder went back
  // to the start.)
  const seekTo = (targetSec: number) => {
    const v = videoRef.current;
    if (!v || !effectiveDuration) return;
    v.currentTime = Math.max(0, Math.min(effectiveDuration, targetSec));
  };
  const onSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!effectiveDuration) return;
    seekTo((parseFloat(e.target.value) / 100) * effectiveDuration);
  };

  // Puts the audio picked on what plays (lib/languages.ts
  // audioRenditionFor): /play/info names a track as the file tags it
  // ("ger", its title), the master its rendition by NAME and LANGUAGE
  // ("German", "de" on a packaged title). hls.js gets it as its audio
  // preference - by language, by name too between two of one language - so
  // a pick plays at once, in whichever audio group the level carries it,
  // and a source built afresh (a quality switch, a reload, Try again)
  // starts on it rather than on the master's DEFAULT. Natively: the video's
  // audio track of it. There the caps say `native` (hooks/useDeviceCaps.ts)
  // and the master has Apple's shape - a stereo group and, for a browser
  // that decodes E-AC-3, a 5.1 group of the same members, alike but for
  // codec and channels - and /play/info lists one track per member, named
  // as the browser labels its audio tracks. The browser lists a member
  // once and plays it from the group it picks (WebKit: one "English",
  // playing the 5.1 companion where it decodes it), so there is no 5.1 of
  // a track apart to offer: the menu is the members, and the browser
  // chooses stereo or 5.1.
  const selectAudio = (idx: number, hls: Hls | null) => {
    const tracks = infoRef.current?.audio_tracks ?? [];
    const place = tracks.findIndex((t) => t.index === idx);
    if (place < 0) return;
    tracksStirredRef.current = performance.now();
    if (hls) {
      const all = hls.allAudioTracks;
      const pick = all[audioRenditionFor(tracks[place], place, all)];
      if (!pick) return;
      const twins = all.filter((t) => t.groupId === pick.groupId && t.lang === pick.lang).length > 1;
      hls.setAudioOption(pick.lang ? { lang: pick.lang, ...(twins ? { name: pick.name } : {}) } : { name: pick.name });
      return;
    }
    const list = (videoRef.current as NativeAudioVideo | null)?.audioTracks;
    if (!list || list.length < 2) return;
    const native = Array.from({ length: list.length }, (_, k) => ({ name: list[k].label, lang: list[k].language }));
    const i = audioRenditionFor(tracks[place], place, native);
    if (i < 0) return;
    // Every one set: the browser enables the master's DEFAULT on a new
    // source, and the one picked may be on already beside it.
    for (let k = 0; k < list.length; k++) {
      const on = k === i;
      if (list[k].enabled !== on) list[k].enabled = on;
    }
  };
  // The Settings preference (picked when /play/info answers) and every pick
  // reach the source playing.
  useEffect(() => {
    selectAudio(streamAudioIdx, hlsRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamAudioIdx, info]);

  // Manual audio-track switch from the audio menu: the track's rendition,
  // in place - no rebuilt source, the position stays.
  const switchAudio = (idx: number) => {
    // The person's from here on, the track that plays already too: no
    // later answer of /play/info picks for this title (lib/audioPick.ts).
    audioPickRef.current = personPicked(audioPickRef.current);
    if (idx === streamAudioIdx) {
      setOpenMenu(null);
      return;
    }
    setActionLabel(PLAYER_STATUS.switchingAudio);
    reportEvent('audio_switch', { from: streamAudioIdx, to: idx });
    streamAudioIdxRef.current = idx;
    selectAudio(idx, hlsRef.current);
    setStreamAudioIdx(idx);
    setOpenMenu(null);
  };

  // The viewer's pick - the menu, or one of their devices - which is kept with
  // the title too (11.C56); a start's wish is switched to and no more.
  const pickAudio = (idx: number) => {
    const track = infoRef.current?.audio_tracks?.find((t) => t.index === idx);
    if (track) keepPick({ audio: audioPickOf(track) });
    switchAudio(idx);
  };

  // The picture on screen, held over the video while a quality pick
  // rebuilds the source - the <video> shows black from the moment the old
  // source goes - under "Switching to …" (lib/heldFrame.ts). Nothing where
  // no picture shows yet.
  const holdFrame = () => {
    const v = videoRef.current;
    const canvas = heldFrameRef.current;
    const size = v ? frameToHold(v) : null;
    if (!v || !canvas || !size) return;
    try {
      canvas.width = size.width;
      canvas.height = size.height;
      canvas.getContext('2d')?.drawImage(v, 0, 0, size.width, size.height);
    } catch {
      return;
    }
    heldOnRef.current = qoe.source;
    setFrameHeld(true);
  };
  // The held picture goes once the new source has its first frame at the
  // playhead - two animation frames later, so that frame is painted under
  // it (releaseFrame) - or at once where the player gave up (dropFrame).
  const dropFrame = () => {
    heldOnRef.current = null;
    setFrameHeld(false);
    const canvas = heldFrameRef.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  };
  const releaseFrame = () => {
    const v = videoRef.current;
    if (!v || !releasesHeldFrame(heldOnRef.current, { source: qoe.source, readyState: v.readyState, seeking: v.seeking })) return;
    const held = heldOnRef.current;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        // A later pick holds a picture of its own.
        if (heldOnRef.current === held) dropFrame();
      }),
    );
  };
  useEffect(() => {
    if (fatalError && heldOnRef.current !== null) dropFrame();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fatalError]);

  // Manual quality switch from the quality menu: a transcode rung, or on a
  // packaged title Auto (q=auto, its ladder) or one of its rungs (q=<name>,
  // that rung alone). Changing streamQuality flips playUrl, which tears
  // hls.js down and loads the new master; the playhead is kept for
  // hls.js's startPosition and onLoadedMetadata to put back. The picture
  // on screen stays until the new quality's first frame (holdFrame).
  const switchQuality = (q: Quality, label = nameOfQuality(q)) => {
    if (q === streamQuality) {
      setOpenMenu(null);
      return;
    }
    holdFrame();
    // A pick says nothing: a notice of the player's own change goes with it.
    setPendingNotice(null);
    setQualityNotice(null);
    const wallTime = videoRef.current?.currentTime ?? 0;
    setBuffering(true);
    setActionLabel(switchingTo(label));
    reportEvent('quality_switch', { from: streamQuality, to: q, manual: true });
    // The source this builds: its first rendition is the viewer's pick.
    qoe.manualSource = qoe.source + 1;
    recordSwitch(`→ ${label}`, 'manual', `at ${fmt(wallTime)}`);
    keepPosition();
    setStreamQuality(q);
    setOpenMenu(null);
  };

  // A pick in a packaged title's menu. The entry already on is no switch -
  // Auto included, which is also what the q=high the player starts with is
  // served as.
  const pickPackagedQuality = (entry: PlayQuality) => {
    if (chosenPackaged?.name === entry.name) {
      setOpenMenu(null);
      return;
    }
    switchQuality(entry.name, entry.label);
  };

  const onVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = videoRef.current;
    if (!v) return;
    const nv = parseFloat(e.target.value);
    v.volume = nv;
    if (nv > 0 && v.muted) v.muted = false;
  };

  // Leave the player (lib/playerBack.ts). Opened from a page of the app,
  // back goes one step back in the browser's history, to that page: a row
  // of episodes leaves one entry, each replacing the one before, so the
  // entry before the player's is the page it was opened from. Opened
  // directly - a link, an address typed, a reload - it leaves for its
  // natural parent: the series for an episode, the title's page, home as a
  // last resort. An extra goes back where the viewer came from - the
  // title's page, the home screen's hero - or to the title's page when it
  // opened in a tab of its own.
  const goBack = () => {
    if (extra) {
      if (window.history.length > 1) window.history.back();
      else window.location.assign(toApp(`/i/${encodeURIComponent(itemId)}`));
      return;
    }
    const dest = parentSeriesId
      ? `/i/${encodeURIComponent(parentSeriesId)}`
      : itemId
        ? `/i/${encodeURIComponent(itemId)}`
        : '/';
    const leave = playerBack(fromApp, dest);
    if (leave.by === 'back') {
      window.history.back();
      return;
    }
    // Replace so the player URL drops out of history. Otherwise the
    // browser's Back from the series page lands right back on the
    // episode the user just left.
    window.location.replace(toApp(leave.to));
  };

  // ---- The person's other devices (lib/deviceAsks.ts) -------------------
  // What another device asks is done by the same controls as the player's
  // own, and the controls show with who asked ("" for a sender without a
  // name), as long as they show.
  const account = subjectOf(token);
  const [askedFrom, setAskedFrom] = useState<string | null>(() =>
    order ? senderName(order.wish.from) : askedFromOf(itemId, account),
  );
  useEffect(() => dropAskedFrom(itemId), [itemId]);
  useEffect(() => {
    if (!chromeVisible) setAskedFrom(null);
  }, [chromeVisible]);
  // The person in front of the player steers from here on: a key, a tap or a
  // click takes the line away, and the controls stay.
  useEffect(() => {
    if (askedFrom === null) return;
    const own = (e: Event) => {
      tookOverRef.current = e;
      setAskedFrom(null);
    };
    window.addEventListener('keydown', own, true);
    window.addEventListener('pointerdown', own, true);
    return () => {
      window.removeEventListener('keydown', own, true);
      window.removeEventListener('pointerdown', own, true);
    };
  }, [askedFrom]);
  // The part a press could skip now, as the controls offer it: the intro,
  // the recap, the credits of the last one.
  const partOnScreen: Part | null = inIntro ? 'intro' : inRecap ? 'recap' : inCredits && !nextEp ? 'credits' : null;
  const playerState = (): PlayerStateName => {
    if (order && !order.over) return 'loading';
    const v = videoRef.current;
    if (!v || v.ended) return 'paused';
    if (v.paused) return isPausedNotWaiting(v, userWantsPlayingRef.current, buffering, startPendingRef.current) ? 'paused' : 'loading';
    return v.readyState < HTMLMediaElement.HAVE_FUTURE_DATA ? 'loading' : 'playing';
  };
  const folderOf = (url: string | undefined) => renditionFolder(url, playUrl ?? '', window.location.href);
  // The audio that plays, as the master names its folder; else as /play/info
  // does.
  const playingAudioName = () => {
    const hls = hlsRef.current;
    return (
      folderOf(hls?.audioTracks?.[hls.audioTrack]?.url) ??
      infoRef.current?.audio_tracks?.find((t) => t.index === streamAudioIdxRef.current)?.rendition
    );
  };
  // The menu's track a name stands for: its own rendition first, then the
  // same one in the other audio group.
  const audioByName = (name: string): boolean => {
    const tracks = infoRef.current?.audio_tracks ?? [];
    const all = hlsRef.current?.allAudioTracks ?? [];
    const picks = tracks.map((t, place) => all[audioRenditionFor(t, place, all)]);
    let at = tracks.findIndex((t, i) => t.rendition === name || folderOf(picks[i]?.url) === name);
    if (at < 0) {
      at = picks.findIndex((p) => p !== undefined && all.some((a) => a.name === p.name && a.lang === p.lang && folderOf(a.url) === name));
    }
    if (at < 0) return false;
    pickAudio(tracks[at].index);
    return true;
  };
  // As the play button starts it, but a browser that refuses without a click
  // leaves the player as it was.
  const askedPlay = async (): Promise<'started' | 'refused'> => {
    const v = videoRef.current;
    if (!v) return 'refused';
    session.act();
    const wanted = userWantsPlayingRef.current;
    userWantsPlayingRef.current = true;
    if (!v.paused) return 'started';
    const wasMuted = v.muted;
    // A title the browser never started gets its sound, as from the button.
    const fromStart = startPendingRef.current;
    if (fromStart) v.muted = false;
    notePlayPressed(v);
    let asked: Promise<void>;
    try {
      asked = Promise.resolve(v.play());
    } catch (e) {
      asked = Promise.reject(e);
    }
    // A source still loading: it starts when it can.
    const result = await Promise.race([
      asked.then(
        () => 'started' as const,
        (e: unknown) => ((e as { name?: string } | null)?.name === 'NotAllowedError' ? ('refused' as const) : ('started' as const)),
      ),
      new Promise<'started'>((done) => window.setTimeout(() => done('started'), ASKED_PLAY_MS)),
    ]);
    if (result === 'refused') {
      v.muted = wasMuted;
      userWantsPlayingRef.current = wanted;
      return 'refused';
    }
    if (fromStart) {
      setStartPending(false);
      setPlayerMuted(false);
    }
    return 'started';
  };
  // The level and mute asked, as the controls set them: a level above nothing
  // brings the sound back where nothing is said of mute. A browser stops a
  // video it played muted where the sound comes on without a click on the
  // page: it plays on then, muted and at the level it had.
  const askedSound = (level: number | undefined, mute: boolean | undefined): 'done' | 'refused' => {
    const v = videoRef.current;
    if (!v) return 'done';
    const playingMuted = !v.paused && v.muted && playerMutedRef.current;
    const before = v.volume;
    if (level !== undefined) v.volume = level / 100;
    const muted = mute ?? (level !== undefined && level > 0 ? false : v.muted);
    if (muted !== v.muted) v.muted = muted;
    if (playingMuted && !v.muted && v.paused) {
      // Muted first: a level changed with the sound on would read as
      // the viewer having brought it back.
      v.muted = true;
      v.volume = before;
      v.play().catch(() => undefined);
      return 'refused';
    }
    return 'done';
  };
  // A title on its way here, by this browser's own move: nothing is asked of
  // it until that has ended, but stop, which ends it.
  const movingHere = () => !!order?.wish.local && !order.over;
  // Where the title stands: a place that still waits for the source, else the
  // video's. null before the saved one is read: nothing says where that is.
  const place = (): number | null => {
    const waiting = pendingSeekRef.current;
    if (waiting !== null) return waiting;
    const at = videoRef.current?.currentTime ?? 0;
    return !placeReadRef.current && (!resumeChecked || !at) ? null : at;
  };
  const askedControls = (): AskedControls => ({
    covered: () => bugDialogOpen,
    stuck: () => (movingHere() ? 'not_now' : notFound ? 'title_not_found' : !videoRef.current || !playUrl || fatalError ? 'not_now' : null),
    state: playerState,
    ended: () => videoRef.current?.ended === true,
    position: () => videoRef.current?.currentTime ?? 0,
    duration: () => effectiveDurationRef.current || 0,
    play: askedPlay,
    pause: () => {
      userWantsPlayingRef.current = false;
      videoRef.current?.pause();
    },
    seek: seekTo,
    part: () => partOnScreen,
    skip: skipSegment,
    neighbour: (to, sender) => {
      const id = extra ? null : to === 'next' ? nextEpisodeId : (episodeNav.prev?.id ?? null);
      return id
        ? () => {
            holdAskedFrom(sender, id, account);
            goToEpisode(id, to === 'next');
          }
        : null;
    },
    // The audio once the source is up, the subtitles once both lists of them
    // have answered; an extra has none.
    tracksKnown: (kind) =>
      kind === 'audio' ? (infoSettled || infoRef.current !== null) && sourceUpRef.current : !!extra || (subsSettled && infoSettled),
    audio: audioByName,
    subtitles: (name) => {
      if (name === null) {
        chooseSub(null);
        return true;
      }
      const sub = mergedSubs.find((s) => s.id === subtitleId(name));
      if (!sub) return false;
      chooseSub(sub);
      return true;
    },
    sound: askedSound,
    leave: goBack,
    title: () => ({ itemId, extraId: extra?.ref.id ?? null }),
    handOver: async () => {
      const v = videoRef.current;
      const at = place();
      if (at === null) return null;
      // Moved from here: said before the player leaves.
      handedOver(itemId);
      // As it was before the pause.
      const state = userWantsPlayingRef.current && !startPendingRef.current && v && !v.ended ? 'playing' : 'paused';
      userWantsPlayingRef.current = false;
      v?.pause();
      const saved = savePlace();
      handedRef.current = true;
      await saved;
      session.handOff();
      return { state, positionSec: at };
    },
  });
  useAskedPlayer({
    controls: askedControls,
    shows: () => ({
      itemId,
      extraId: extra?.ref.id ?? null,
      positionSec: videoRef.current?.currentTime ?? 0,
      paused: !userWantsPlayingRef.current,
      covered: bugDialogOpen || movingHere(),
      save: savePlace,
    }),
    playing,
    asked: (from) => {
      setAskedFrom(from);
      showChromeRef.current();
    },
  });
  // What the beat says of this player for the others: all of it only where
  // the server tells devices of each other.
  session.report = () => {
    const v = videoRef.current;
    const base = reportOf(v);
    if (!v || !devicesOffered()) return base;
    return fullReport(base, {
      loading: playerState() === 'loading',
      known: v.readyState >= HTMLMediaElement.HAVE_METADATA,
      positionSec: v.currentTime,
      durationSec: effectiveDurationRef.current || 0,
      rate: v.playbackRate,
      audio: playingAudioName(),
      subtitle: activeSubId,
      volume: v.volume,
      muted: v.muted,
      part: partOnScreen,
    });
  };
  // A beat at every change of it (CHANGE_GAP_MS apart at least); a seek says
  // its own (onSeeked).
  useEffect(() => {
    if (devicesOffered()) session.changed();
  }, [session, playing, buffering, playbackRate, volume, muted, streamAudioIdx, activeSubId, partOnScreen, effectiveDuration]);
  const senderKind = askedFrom ? devicesState().devices.find((d) => d.name === askedFrom)?.kind : undefined;

  // **devices**: this title leaves for another of the person's devices.
  const others = usePlayerDevices(
    itemId,
    extra?.ref.id ?? null,
    () => {
      const v = videoRef.current;
      const id = session.id();
      if (!v || !id) return null;
      const at = place();
      const audio = fittingName(playingAudioName() ?? undefined);
      const subtitle = activeSubId ? fittingName(subtitleName(activeSubId)) : null;
      return {
        itemId,
        ...(extra ? { extraId: extra.ref.id } : {}),
        ...(at === null ? {} : { positionSec: Math.floor(at) }),
        paused: !userWantsPlayingRef.current,
        ...(audio === undefined ? {} : { audio }),
        ...(subtitle === undefined ? {} : { subtitle }),
        session: id,
      };
    },
    displayTitle,
    openMenu === 'devices',
  );
  // While the title loads elsewhere the controls stay.
  const movingAway = others.moving !== null;
  useEffect(() => {
    if (!movingAway) return;
    const keep = () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      setChromeVisible(true);
    };
    keep();
    const held = window.setInterval(keep, 1_000);
    return () => {
      window.clearInterval(held);
      showChromeRef.current();
    };
  }, [movingAway]);

  // A start of another device (hooks/useStartOrder.ts).
  const starting = useStartOrder(
    order,
    {
      video: () => videoRef.current,
      failure: () => (notFoundRef.current ? 'title_not_found' : gaveUpRef.current ? 'cannot_play' : null),
      choose: (wish) => {
        const known = extra ? infoRef.current !== null && sourceUpRef.current : infoSettled && subsSettled;
        if (!known) return null;
        return (async () => {
          if (wish.subtitle !== undefined && !extra) {
            const sub = wish.subtitle === null ? null : mergedSubs.find((s) => s.id === subtitleId(wish.subtitle!));
            if (sub !== undefined) chooseSub(sub, false);
          }
          if (wish.audio === null) return;
          const tracks = infoRef.current?.audio_tracks ?? [];
          let picked = startAudio(tracks, wish.audio);
          if (picked === null && !extra) {
            const params = new URLSearchParams({ caps: withEac3(capsParamRef.current), q: streamQualityRef.current });
            if (sessionPassRef.current) params.set('stream', sessionPassRef.current);
            const r = await fetch(`/api/v1/items/${itemId}/play/info?${params}`, { headers: { Authorization: `Bearer ${bearerRef.current}` } });
            const wider = r.ok ? ((await r.json()) as PlayInfo).audio_tracks : null;
            picked = startAudio(tracks, wish.audio, wider);
          }
          if (picked !== null) switchAudio(picked);
        })();
      },
      loaded: () => {
        const v = videoRef.current;
        if (!v || !sourceUpRef.current || v.seeking || pendingSeekRef.current !== null) return false;
        return v.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA && (!calls.progress || resumeChecked);
      },
      duration: () => effectiveDurationRef.current || 0,
      play: () => {
        userWantsPlayingRef.current = true;
        tryAutoplay();
      },
      save: savePlace,
    },
    session,
    token,
  );
  // It is under way or done: the controls show, with who asked, as long as
  // after any ask; a way back from one that stopped the title leaves again.
  useEffect(() => {
    if (!order || starting) return;
    setAskedFrom(senderName(order.wish.from));
    showChromeRef.current();
  }, [order, starting]);
  useEffect(() => {
    if (back?.stop) goBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bugDialog = bugDialogOpen ? (
    <BugReportDialog
      details={fatalError?.tech || undefined}
      extraContext={{
        itemId,
        ...(extra ? { extraId: extra.ref.id } : {}),
        mode: effectiveMode,
        positionSec: String(Math.floor(current)),
        quality: streamQuality,
      }}
      onClose={() => setBugDialogOpen(false)}
    />
  ) : null;

  if (notFound) {
    if (extra) return <TrailerNotAvailable online={extra.online} />;
    return <StatusPage title={removedTitle('title')} />;
  }
  // Where an extra does not play, its title's trailer online.
  const failureLink = extra ? onlineLink(extra.online) : undefined;

  if (!playUrl) {
    // No stream token (yet): nothing to attach. Spins until it comes -
    // or, past the startup deadline, says the title won't start.
    return (
      <div className="fixed inset-0 bg-black text-white flex items-center justify-center">
        {fatalError ? (
          <PlaybackFailure
            title={fatalError.title}
            label={fatalError.label}
            reportedId={reportedId}
            onRetry={retryPlayback}
            onBack={goBack}
            onReport={feedbackAvailable() ? () => setBugDialogOpen(true) : undefined}
            link={failureLink}
          />
        ) : (
          // The spinner alone, in its square frame; a screen reader hears
          // "Loading".
          <div role="status" className={WAITING_SQUARE}>
            <Loader2 aria-hidden className="w-8 h-8 animate-spin text-chino-fg" />
            <span className="sr-only">{LOADING_NAME}</span>
          </div>
        )}
        {bugDialog}
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      // Fixed positioning + insets-zero pins the wrap to the visual
      // viewport edge regardless of which viewport unit the browser
      // uses (lvh / svh / dvh). Without this, the dynamic-viewport
      // dance during URL-bar collapse left a 1 px sliver of body
      // background (#0d1117) showing at the top edge in mobile
      // Chrome — the user reported it as "1 px wide bar at the top
      // in fullscreen". inset-0 is equivalent to top/right/bottom/
      // left:0 so the wrap snaps to whatever the OS / browser
      // currently considers "all the way to the edge".
      className="fixed inset-0 bg-black overflow-hidden text-white"
    >
      <video
        ref={videoRef}
        // No `src` attribute — hls.js attaches and drives the source.
        // (On Safari we fall back to native HLS and DO set v.src
        // directly from the useEffect, not via React props.)
        // touch-manipulation: a double tap on the picture is the player's
        // (lib/doubleTap.ts), never the browser's zoom.
        className={`absolute inset-0 w-full h-full touch-manipulation ${VIDEO_CLASS}`}
        // Who draws the text subtitle: the player (SubtitleOverlay), and a
        // cue the browser shows anyway is invisible (lib/subtitleLook.ts
        // cueCss); else the browser.
        data-cues={nativeCues ? 'browser' : CUES_DRAWN_BY_PAGE}
        crossOrigin="anonymous"
        // `autoPlay` attribute intentionally omitted: the browser's
        // built-in autoplay fires on EVERY src change (including
        // token-renew / quality-switch / audio-switch), which defeats
        // the userWantsPlayingRef pause-survives-src-change gate. We
        // drive initial autoplay through tryAutoplay() in
        // onLoadedMetadata, which IS gated.
        playsInline
        onPlay={(e) => {
          // A media key or a headset plays the element itself.
          if (startHolds()) return void e.currentTarget.pause();
          // The player plays only what is wanted: any other play is the
          // person's (a media key), and wanted from here on.
          pausedByElementRef.current = false;
          userWantsPlayingRef.current = true;
          if (pausedSourceRef.current) {
            pausedSourceRef.current = false;
            session.act();
          }
          setPlaying(true); session.resume(); reportEvent('play', { t: videoRef.current?.currentTime });
        }}
        onPause={(e) => {
          if (sourceUpRef.current) pausedSourceRef.current = true;
          pausedAtRef.current = Date.now();
          browserPausedRef.current = document.visibilityState === 'hidden'
            && pausedAtRef.current - hiddenAtRef.current <= BROWSER_PAUSE_MS && !inPictureInPicture(e.currentTarget);
          takePause(e.currentTarget);
          setPlaying(false);
          reportEvent('pause', { t: e.currentTarget.currentTime });
          // Browser-initiated pauses (network underrun, decode hiccup)
          // do NOT fire `waiting` first, so the buffer overlay never
          // appears and the user sees a frozen video with no signal.
          // If the user wanted playback at this moment, treat the
          // pause as a stall: show the spinner. onCanPlay below
          // resumes once enough data has buffered.
          // Don't overwrite the label if a decode error is pending —
          // recoverFault sets a more specific label ("Skipping bad
          // frame…") and gets cleared by onPlaying/onCanPlay.
          // Without this guard, the pause event (which also fires
          // when error fires) raced ahead of recoverFault and the
          // user only ever saw the generic "Reconnecting…" message.
          if (userWantsPlayingRef.current && !e.currentTarget.ended && !e.currentTarget.error) {
            setBuffering(true);
            setActionLabel(PLAYER_STATUS.reconnecting);
          }
          // Playback quality (lib/qoe.ts): a pause with nothing buffered
          // ahead while the viewer watches is the browser stalling; any
          // other - the viewer's, a media key's, the title's end - ends a
          // stall.
          const pv = e.currentTarget;
          const stalled = userWantsPlayingRef.current && !pv.ended && !pv.error
            && document.visibilityState === 'visible' && bufferedAheadOf(pv) < 0.5;
          reportRebuffer(qoe.rebuffer.paused(performance.now(), !stalled, pv.currentTime, stallSegment()));
        }}
        onSeeking={() => qoe.rebuffer.seeking()}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrent(v.currentTime);
          // A beat that is due goes now: a hidden tab's timers are slowed,
          // and the video's time still comes.
          session.tick();
          // Playback quality: a stall ends when the playhead moves again;
          // without a frame callback, its first move is the first frame.
          const now = performance.now();
          reportRebuffer(qoe.rebuffer.time(now, v.currentTime, { paused: v.paused, seeking: v.seeking, started: qoe.clock.frameAt !== null }));
          if (qoe.clock.frameAt === null && typeof v.requestVideoFrameCallback !== 'function') {
            if (v.paused || v.seeking) qoe.lastTime = -1;
            else if (qoe.lastTime < 0) qoe.lastTime = v.currentTime;
            else if (v.currentTime > qoe.lastTime) firstFrame(qoe.playingAt ?? now, 'timeupdate');
          }
          // Refresh the buffered overlay too — onProgress doesn't fire
          // when the buffer trails the playhead (network steady-state
          // playback) but timeupdate fires ~4x/s, which is more than
          // enough to keep the indicator alive.
          const dur = apiDurationSecRef.current || v.duration || 0;
          if (dur > 0 && v.buffered && v.buffered.length > 0) {
            let endSec = 0;
            for (let i = 0; i < v.buffered.length; i++) {
              if (v.currentTime >= v.buffered.start(i) && v.currentTime <= v.buffered.end(i)) {
                endSec = v.buffered.end(i);
                break;
              }
            }
            if (endSec > 0) {
              setBufferedPct(Math.min(100, (endSec / dur) * 100));
            }
          }
        }}
        onProgress={(e) => {
          const v = e.currentTarget;
          const dur = apiDurationSecRef.current || v.duration || 0;
          if (dur <= 0 || !v.buffered || v.buffered.length === 0) return;
          let endSec = 0;
          for (let i = 0; i < v.buffered.length; i++) {
            if (v.currentTime >= v.buffered.start(i) && v.currentTime <= v.buffered.end(i)) {
              endSec = v.buffered.end(i);
              break;
            }
          }
          if (endSec > 0) {
            setBufferedPct(Math.min(100, (endSec / dur) * 100));
          }
        }}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration);
          // A rebuilt source (a quality or caps switch, a stall, a fault,
          // a resumed tab) goes back to where the old one was; the first
          // source to a resume position. hls.js was given the position
          // as its startPosition and may be there already.
          const target = restorePosition(pendingSeekRef.current, e.currentTarget.duration);
          pendingSeekRef.current = null;
          if (target != null && Math.abs(e.currentTarget.currentTime - target) > 0.5) {
            try { e.currentTarget.currentTime = target; } catch { /* ignore */ }
          }
          // Re-apply the user-chosen playback rate after a src swap —
          // the browser resets video.playbackRate to 1 whenever the
          // src changes (quality switch, token rotation, tab-resume
          // reload), and onLoadedMetadata is the right point to put
          // it back so a user watching at 1.5x stays at 1.5x across
          // those internal swaps.
          try { e.currentTarget.playbackRate = playbackRate; } catch { /* ignore */ }
          // Honour user-initiated pause: don't auto-resume on internal
          // src changes (token rotation, quality switch). Explicitly
          // pause to override any other autoplay path (browser default,
          // canplay handler, etc) that might have kicked in between
          // src swap and this handler.
          if (userWantsPlayingRef.current) {
            tryAutoplay();
          } else {
            e.currentTarget.pause();
          }
        }}
        onVolumeChange={(e) => {
          setVolume(e.currentTarget.volume);
          setMuted(e.currentTarget.muted);
          if (!e.currentTarget.muted) setPlayerMuted(false);
        }}
        onEnded={(e) => {
          // An extra ends: back where the viewer came from.
          if (extra) {
            goBack();
            return;
          }
          const v = e.currentTarget;
          // Fragmented MP4 + empty_moov makes the browser compute
          // duration from "last fragment end_time seen". When ffmpeg
          // is killed (client disconnect, OOM, etc) the stream
          // truncates mid-source, the watched-time catches up to that
          // truncated duration, and the browser fires `ended`. Defer
          // to recoverFault, which de-dupes with any onError that
          // fired in the same moment.
          const wall = v.currentTime || 0;
          if (apiDurationSec > 0 && apiDurationSec - wall > 60) {
            recoverFault('premature_eof', { seen: v.duration, expected: apiDurationSec });
          }
        }}
        onWaiting={() => { setBuffering(true); onStall(); reportEvent('waiting', { t: videoRef.current?.currentTime, q: streamQuality }); qoeWaiting(); }}
        onLoadedData={() => { startedRef.current = true; sourceUpRef.current = true; releaseFrame(); }}
        onSeeked={() => {
          releaseFrame();
          if (devicesOffered()) session.changed();
        }}
        onRateChange={() => {
          if (devicesOffered()) session.changed();
        }}
        onPlaying={() => {
          startedRef.current = true; setBuffering(false); setActionLabel(null); reportTrailerPlay();
          releaseFrame();
          qoe.playingAt = performance.now();
          qoe.rebuffer.playing(qoe.playingAt);
        }}
        onCanPlay={(e) => {
          startedRef.current = true;
          setBuffering(false);
          setActionLabel(null);
          releaseFrame();
          // Pair with the onPause stall recovery above: when the
          // browser silently paused on a buffer underrun and now has
          // data again, kick playback off ourselves. Skip if the user
          // had explicitly paused (userWantsPlayingRef === false).
          if (userWantsPlayingRef.current && e.currentTarget.paused && !e.currentTarget.ended) {
            // The player's own play, not the viewer's.
            pausedSourceRef.current = false;
            e.currentTarget.play().catch(() => undefined);
          }
        }}
        // A mouse click on the picture plays or pauses, as on any desktop
        // player. A tap does not: on a phone the tap is how the controls
        // come up (and go away again) — the pointerdown handler above does
        // that — and the tap that showed them also paused the film.
        onClick={() => {
          if (lastPointerTypeRef.current === 'mouse') userTogglePlay();
        }}
      >
        {/* Only the ACTIVE subtitle is a <track> element. Chrome
            prefetches every track on mount regardless of mode, so a
            mkv with 26 embedded subtitle streams would fire 26
            simultaneous ffmpeg subtitle extracts on chino-stream and
            OOM the pod. Render-on-demand keeps it to one - one subtitle
            at a time - and the menu still lists every option (subMenu).
            Its mode is driven by activeSubId via the effect above;
            `default` is intentionally omitted. Bitmap formats (PGS) are
            rendered via libpgs-js onto the canvas sibling below —
            <track> can only carry text formats. */}
        {activeSub && !activeSub.picture && (
          <track
            key={`${activeSub.id}|${activeSub.url}`}
            id={activeSub.id}
            kind="subtitles"
            src={activeSub.url}
            srcLang={activeSub.tag || undefined}
            label={activeSub.label}
          />
        )}
      </video>
      {/* The last picture of the quality before a pick, over the video
          until the new quality's first frame (holdFrame) - never a black
          frame between. Always there, hidden while nothing is held, so a
          pick can draw on it at once. */}
      <canvas ref={heldFrameRef} aria-hidden className={`${HELD_FRAME} ${frameHeld ? '' : 'hidden'}`} />
      {/* The look of a cue the browser draws itself (lib/subtitleLook.ts). */}
      <style>{CUE_CSS}</style>
      {/* The PGS subtitle's pictures: each drawn where the video takes it,
          whole on screen, the low ones above the controls while they show,
          on a canvas placed and sized round them at the screen's own
          resolution (hooks/usePictureLayers.ts). Inert (pointer-events:
          none), so clicks pass through to the video for play/pause. Keyed
          per active PGS sub id, so another track starts on a fresh canvas;
          only mounted while a PGS sub is active. */}
      {activePgsSub && (
        <canvas
          key={`pgs-${activePgsSub.id}`}
          ref={pgsCanvasRef}
          aria-hidden
          className="absolute left-0 top-0 w-0 h-0 pointer-events-none"
        />
      )}

      {/* The text subtitle on, drawn by the player in the one look, over
          the picture and under the controls; the browser draws it
          instead while it shows the video itself (nativeCues). */}
      {!nativeCues && (
        <SubtitleOverlay
          picture={picture.region}
          boxHeight={picture.boxHeight}
          lines={subLines}
          lang={activeSub?.tag || undefined}
          clear={chromeVisible ? bottomBarHeight : 0}
        />
      )}

      {/* Waiting for the picture: the spinner and its line on a solid
          panel in the middle, as every control over the picture
          (WAITING_PANEL) - the picture under it undimmed. */}
      {(buffering || starting) && !fatalError && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          {/* With a line, a panel; the spinner alone, a square frame. */}
          <div className={waitingPanel(!!actionLabel)}>
            <Loader2 className={`${actionLabel ? 'w-12 h-12' : 'w-8 h-8'} animate-spin text-chino-fg`} aria-hidden />
            {/* What it is doing, where the spinner alone doesn't say it;
                else nothing. */}
            <p role="status" className={actionLabel ? WAITING_LINE : 'sr-only'}>
              {actionLabel ?? LOADING_NAME}
            </p>
          </div>
        </div>
      )}

      {/* A double tap's mark (lib/doubleTap.ts): rewind or fast forward and
          the seconds so far, in the middle of the half that was tapped,
          from the second tap until 0.6 seconds after the last. Only the
          picture under it is darkened; the controls are as they were. */}
      {skipMark && (
        <div aria-hidden className={`${SKIP_MARK} ${SKIP_MARK_PLACE[skipMark.half]}`}>
          {skipMark.half === 'left' ? <Rewind className="w-8 h-8" /> : <FastForward className="w-8 h-8" />}
          <span>{markWords(skipMark.half, skipMark.seconds)}</span>
        </div>
      )}

      {/* Terminal-error overlay — the player gave up (startup deadline,
          circuit breakers). Try again rebuilds the source where it was;
          Back leaves the player (the overlay covers its top bar); Report
          a bug opens the manual dialog empty, for the viewer's words, the
          technical signature under its "details", sent with them. */}
      {fatalError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-chino-bg">
          <PlaybackFailure
            title={fatalError.title}
            label={fatalError.label}
            reportedId={reportedId}
            onRetry={retryPlayback}
            onBack={goBack}
            onReport={feedbackAvailable() ? () => setBugDialogOpen(true) : undefined}
            link={failureLink}
          />
        </div>
      )}

      {/* The browser wouldn't start the title by itself: "play", the one
          emphasized action, solid, over the picture undimmed - its whole
          area takes the press. Never "click", which a touch screen has
          none of. The press starts it with its sound (pressPlay). */}
      {needsClickToPlay && (
        <button
          onClick={startFromButton}
          aria-label={START_PLAYBACK}
          className="absolute inset-0 flex items-center justify-center"
        >
          <span aria-hidden className={START_PLAYBACK_BUTTON}>
            <Play className="w-4 h-4" />
            {START_PLAYBACK}
          </span>
        </button>
      )}

      {/* The toasts at the top - the quality notice, reconnecting,
          "unmute" - 5rem under the status bar's inset (--chino-safe-top),
          under the top bar, which pads for it. One column, so two at once
          stack and each is read whole: a stall the watcher steps down from
          says both what it did and that it is reconnecting. Each on a
          solid surface, never a see-through one over the picture
          (OVER_PICTURE). */}
      {others.said || qualityNotice || reconnecting || (autoplayMuted && !needsClickToPlay) ? (
        <div className="absolute inset-x-4 top-[calc(5rem+var(--chino-safe-top))] flex flex-col items-center gap-2 pointer-events-none">
          {others.said && (
            <div role="status" className={`max-w-full px-4 py-2 text-sm text-center ${OVER_PICTURE}`}>
              {others.said}
            </div>
          )}
          {qualityNotice && (
            <div role="status" className={`max-w-full px-4 py-2 text-sm text-center ${OVER_PICTURE}`}>
              {qualityNotice}
            </div>
          )}
          {reconnecting && (
            <div className={`max-w-full px-4 py-2 text-sm text-center ${OVER_PICTURE}`}>
              Stream paused — reconnecting…
            </div>
          )}
          {/* Only while the player's muting stands: a press of play that
              brought the sound took it away. Chrome - "unmute", in the
              mono face, a word for a mouse, a touch and a key alike. */}
          {autoplayMuted && !needsClickToPlay && (
            <button
              onClick={startUnmuted}
              className={`pointer-events-auto max-w-full ${UNMUTE_CHIP} ${UNMUTE_LOOK}`}
            >
              <VolumeX aria-hidden className="w-4 h-4" />
              <span>{UNMUTE}</span>
            </button>
          )}
        </div>
      ) : null}

      {/* Top chrome */}
      <div
        // Pad top by safe-area-inset so the back arrow + title clear
        // the iOS notch / Android status bar when launched as a PWA or
        // when the iOS Safari status bar is overlaid on the page in
        // landscape. Without this the title was crashing into the
        // 'HH:MM 4G' system bar on iPhone (see #player-mobile-top).
        data-chrome-zone
        style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top, 0px))' }}
        className={`absolute top-0 inset-x-0 px-4 pb-4 bg-gradient-to-b from-black/80 to-transparent transition-opacity [container-type:inline-size] ${CONTROLS_PACE} ${chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        {/* Where this line is narrower than 20 rem, as at 200 % text on a
            phone, who asked takes a line of its own (below). */}
        <div className="flex items-center gap-3 max-[479px]:flex-wrap [@container_(max-width:20rem)]:flex-wrap">
          <button
            // One step back where a page of the app opened the player,
            // else to the title's page, the player's entry replaced
            // (goBack).
            onClick={goBack}
            className={`p-2 ${PICTURE_BUTTON}`}
            title={SCREEN_BAR.back}
            aria-label={SCREEN_BAR.back}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <button
            onClick={() => window.location.assign(toApp('/'))}
            className={`p-2 ${PICTURE_BUTTON}`}
            title="Home"
            aria-label="Home"
          >
            <House className="w-5 h-5" />
          </button>
          <h1 className="min-w-0 text-lg font-medium truncate max-[479px]:flex-1 [@container_(max-width:20rem)]:flex-1">{displayTitle}</h1>
          {others.offered && (
            <button
              onClick={() => toggleMenu('devices')}
              className={`ms-auto shrink-0 p-2 min-[480px]:hidden ${PICTURE_BUTTON}`}
              title={DEVICE_WORDS.devices}
              aria-label={DEVICE_WORDS.devices}
              aria-haspopup="dialog"
              aria-expanded={openMenu === 'devices'}
            >
              <MonitorSmartphone className="w-5 h-5" />
            </button>
          )}
          {/* Who asked from another device, while the controls show (figure
              14.20), or where the title is being moved; said to a screen
              reader once, below. */}
          {(others.moving !== null || askedFrom !== null) && (
            <div aria-hidden className="ms-auto flex min-w-0 max-w-[60%] shrink-0 items-center gap-2 text-sm text-chino-text max-[479px]:max-w-full max-[479px]:basis-full max-[479px]:justify-end [@container_(max-width:20rem)]:max-w-full [@container_(max-width:20rem)]:basis-full [@container_(max-width:20rem)]:justify-end">
              <DeviceIcon kind={others.moving !== null ? undefined : senderKind} className="w-4 h-4 shrink-0" />
              <span className="truncate">{others.moving !== null ? barLine('loading', others.moving) : fromDevice(askedFrom!)}</span>
            </div>
          )}
        </div>
      </div>
      <p role="status" className="sr-only">
        {others.moving !== null ? barLine('loading', others.moving) : askedFrom !== null ? fromDevice(askedFrom) : ''}
      </p>
      {openMenu === 'devices' && others.List && (
        // A zone of the controls, so that a tap in it is none on the picture;
        // its keys are its own.
        <div data-chrome-zone onKeyDown={(e) => e.stopPropagation()}>
          <others.List
            devices={others.devices}
            bar={null}
            chosen={others.chosen}
            inPlayer
            under
            onPick={(does, device) => {
              others.onPick(does, device);
              setOpenMenu(null);
            }}
            onClose={() => setOpenMenu(null)}
          />
        </div>
      )}

      {/* Skip-Intro / Skip-Recap pill: floats above the bottom chrome,
          shown whenever the playhead is inside an intro/recap segment.
          In binge-continuation mode WITH auto-skip enabled, this is
          replaced by the countdown card below — clicking "Watch intro"
          cancels the auto-skip and lets the segment play through. */}
      {inIntro && autoSkipIntroSec != null && !autoSkipIntroDismissed ? (
        <div
          style={{ bottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
          data-picture-card
          className={`absolute right-4 md:right-6 z-10 max-w-sm p-4 ${PICTURE_CARD}`}
        >
          <div className="text-xs uppercase tracking-wider text-chino-muted">Binge mode</div>
          <div className="mt-1 text-white font-medium">
            Skipping intro in {autoSkipIntroSec}…
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              onClick={() => skipSegment('intro')}
              className="px-3 py-1.5 bg-chino-accent hover:brightness-110 text-chino-bg text-sm font-medium flex items-center gap-1"
            >
              <SkipForward className="w-4 h-4" />
              Skip now
            </button>
            <button
              onClick={() => setAutoSkipIntroDismissed(true)}
              className={`px-3 py-1.5 text-sm ${PICTURE_BUTTON}`}
            >
              Watch intro
            </button>
          </div>
        </div>
      ) : (inIntro || inRecap) ? (
        <button
          onClick={() => skipSegment(inIntro ? 'intro' : 'recap')}
          style={{ bottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
          className="absolute right-4 md:right-6 z-10 px-4 py-2 bg-white text-black font-medium shadow-2xl hover:bg-white/90 transition-colors"
        >
          {inIntro ? 'Skip Intro' : 'Skip Recap'}
        </button>
      ) : null}

      {/* Next-episode card with countdown — auto-plays when we hit 0
          unless the user dismisses it. */}
      {inCredits && nextEp && !autoNextDismissed ? (
        <div
          style={{ bottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
          data-picture-card
          className={`absolute right-4 md:right-6 z-10 max-w-sm p-4 ${PICTURE_CARD}`}
        >
          <div className="text-xs uppercase tracking-wider text-chino-muted">Up next</div>
          <div className="mt-1 text-white font-medium truncate">{nextEp.title || 'Next episode'}</div>
          {nextEp.season_number != null && nextEp.episode_number != null ? (
            <div className="text-sm text-chino-muted">
              {episodeCode(nextEp.season_number, nextEp.episode_number, nextEp.episodeEnd)}
            </div>
          ) : null}
          <div className="mt-3 flex items-center gap-2">
            <button
              onClick={() => goToEpisode(nextEp.id, true)}
              className="px-3 py-1.5 bg-chino-accent hover:brightness-110 text-chino-bg text-sm font-medium flex items-center gap-1"
            >
              <Play className="w-4 h-4 fill-current" />
              Play now {autoNextSec != null ? `(${autoNextSec})` : ''}
            </button>
            <button
              onClick={() => setAutoNextDismissed(true)}
              className={`px-3 py-1.5 text-sm ${PICTURE_BUTTON}`}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {inCredits && !nextEp ? (
        <button
          onClick={() => skipSegment('credits')}
          style={{ bottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
          className="absolute right-4 md:right-6 z-10 px-4 py-2 bg-white text-black font-medium shadow-2xl hover:bg-white/90 transition-colors"
        >
          Skip Credits
        </button>
      ) : null}

      {/* Post-credits next-episode preview card. Unlike the recap pill,
          this does NOT skip — the teaser keeps playing underneath. With
          auto-play-next ON it counts down and advances (Cancel keeps the
          teaser); with it OFF it's a plain "Next episode" button. Only
          shown when a next episode actually exists. */}
      {inPreview && nextEpisodeId && !previewNextDismissed ? (
        <div
          style={{ bottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
          data-picture-card
          className={`absolute right-4 md:right-6 z-10 max-w-sm p-4 ${PICTURE_CARD}`}
        >
          <div className="text-xs uppercase tracking-wider text-chino-muted">Next episode</div>
          {nextEp?.title ? (
            <div className="mt-1 text-white font-medium truncate">{nextEp.title}</div>
          ) : null}
          {nextEp?.season_number != null && nextEp?.episode_number != null ? (
            <div className="text-sm text-chino-muted">
              {episodeCode(nextEp.season_number, nextEp.episode_number, nextEp.episodeEnd)}
            </div>
          ) : null}
          <div className="mt-3 flex items-center gap-2">
            <button
              onClick={goToNextEpisode}
              className="px-3 py-1.5 bg-chino-accent hover:brightness-110 text-chino-bg text-sm font-medium flex items-center gap-1"
            >
              <SkipForward className="w-4 h-4" />
              Next episode {previewNextSec != null ? `in ${previewNextSec}s` : ''}
            </button>
            {previewNextSec != null ? (
              <button
                onClick={() => setPreviewNextDismissed(true)}
                className={`px-3 py-1.5 text-sm ${PICTURE_BUTTON}`}
              >
                Cancel
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Bottom chrome */}
      <div
        // Pad bottom by safe-area-inset so the scrub bar + chrome
        // controls clear the iOS home indicator / Android nav bar
        // (and the URL-bar dead-zone when h-dvh is at its 'small'
        // size mid-scroll).
        data-chrome-zone
        ref={bottomBarRef}
        style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
        className={`absolute bottom-0 inset-x-0 px-4 pt-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent transition-opacity ${CONTROLS_PACE} ${chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        <div className="flex items-center gap-3">
          <span className="text-sm tabular-nums w-16 text-right">{fmt(displayedCurrent)}</span>
          <div
            ref={seekBarRef}
            className="relative flex-1 py-3 -my-3"
            onMouseMove={(e) => {
              if (!effectiveDuration || !seekBarRef.current) return;
              const rect = seekBarRef.current.getBoundingClientRect();
              const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
              setHover({ mouseX: x, sec: (x / rect.width) * effectiveDuration });
            }}
            onMouseLeave={() => setHover(null)}
          >
            {/* Muted track background — segments only colour the
                stretches they cover, so an item with no segments would
                otherwise show a transparent gap (the input's track is
                made transparent in index.css under .chino-seek so
                segments behind it are visible). This thin bar gives
                the unplayed portion a visible base colour. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] bg-white/15"
            />
            {/* Buffered overlay — lighter band showing how far the
                network has fetched past the playhead. Width is the %
                of the catalog/effective duration covered by the
                buffered range containing currentTime. Sits between
                the muted track and the played-progress fill so the
                played fill paints over it. */}
            {effectiveDuration > 0 && bufferedPct > 0 && (
              <div
                aria-hidden
                className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-[6px] bg-white/30 transition-[width] duration-200 ease-linear"
                style={{ width: `${bufferedPct}%` }}
              />
            )}
            {/* Played-progress fill — bright accent band from 0 to the
                playhead. Width tracks displayedCurrent so the fill
                follows the thumb. Above the buffered overlay, below
                the segment chips so segment colours still paint over
                the played portion (so a played intro stays purple,
                etc.). */}
            {effectiveDuration > 0 && (
              <div
                aria-hidden
                className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-[6px] bg-chino-accent"
                style={{ width: `${Math.min(100, (displayedCurrent / effectiveDuration) * 100)}%` }}
              />
            )}
            <input
              type="range"
              min={0}
              max={100}
              step={0.01}
              value={effectiveDuration ? (displayedCurrent / effectiveDuration) * 100 : 0}
              onChange={onSeek}
              // relative + z-30 lifts the thumb above the segment
              // overlays (z-20) so the playhead is always visible on
              // top of intro / credits / recap / sponsor spans. The
              // .chino-seek class kills the native track background
              // so segments paint through the input — the thumb stays
              // visible because it's styled separately. pointer-events-
              // none keeps the chapter-tick buttons (z-20) clickable —
              // the full-area click overlay below (z-10) handles
              // mouse-driven seeking; this input is for keyboard
              // accessibility + visual state only.
              className="chino-seek relative z-30 w-full pointer-events-none"
              aria-label="Seek"
            />
            {/* Full-height click target. The native <input type="range">
                is visually thin (~12 px) and you can only click directly
                on the track or thumb — annoying when the trickplay
                preview makes the whole area feel interactive. This
                overlay covers the entire wrapper (including the py-3
                hover padding above) and translates clicks + drags into
                seekTo() calls. The native input still drives keyboard
                accessibility + visual state; this is purely the mouse
                hit area widened. */}
            {effectiveDuration > 0 ? (
              <div
                // Bigger touch target on phones: the visible bar is
                // only ~8px tall but the hit area extends 14px above
                // and below so a finger can land on the bar without
                // pixel-perfect precision. touch-none disables the
                // browser's pan-y gesture so a drag-to-scrub stays a
                // scrub instead of scrolling the (already non-
                // scrollable) page on iOS Safari.
                className="absolute inset-x-0 -inset-y-3 cursor-pointer z-10 touch-none"
                onPointerDown={(e) => {
                  if (!seekBarRef.current) return;
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  const bar = seekBarRef.current;
                  const target = e.currentTarget;
                  const updateAt = (clientX: number) => {
                    const rect = bar.getBoundingClientRect();
                    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
                    const sec = (x / rect.width) * effectiveDuration;
                    // Drive hover state too so the trickplay preview
                    // shows during a touch scrub — mouse uses
                    // onMouseMove on the outer div, but touch never
                    // fires mouse events and the preview was
                    // invisible on phones. Same path for both.
                    setHover({ mouseX: x, sec });
                    seekTo(sec);
                  };
                  updateAt(e.clientX);
                  // setPointerCapture keeps subsequent pointermove /
                  // pointerup events targeted at this element even if
                  // the finger leaves the bar — works on touch where
                  // window-level mouse listeners wouldn't fire.
                  try { target.setPointerCapture(e.pointerId); } catch { /* unsupported */ }
                  const onMove = (ev: PointerEvent) => updateAt(ev.clientX);
                  const onUp = (ev: PointerEvent) => {
                    target.removeEventListener('pointermove', onMove);
                    target.removeEventListener('pointerup', onUp);
                    target.removeEventListener('pointercancel', onUp);
                    try { target.releasePointerCapture(ev.pointerId); } catch { /* noop */ }
                    // Hide the trickplay overlay once the touch ends.
                    // Mouse hovers clear it via onMouseLeave on the
                    // outer div; touch has no equivalent.
                    if (ev.pointerType !== 'mouse') setHover(null);
                  };
                  target.addEventListener('pointermove', onMove);
                  target.addEventListener('pointerup', onUp);
                  target.addEventListener('pointercancel', onUp);
                  e.preventDefault();
                }}
              />
            ) : null}
            {/* Scrub-bar segment overlay. Two layers:
                  - intro / credits / recap / sponsor render as full
                    coloured spans so the range jumps out at a glance;
                  - chapter boundaries render as thin vertical ticks
                    with the chapter title in a tooltip (clickable to
                    seek to that chapter). */}
            {effectiveDuration > 0 ? (
              <>
                {/* Coloured segment chips. z-20 keeps them above the
                    click-hit overlay (z-10) and the muted track bg,
                    while the input's z-30 thumb still paints over the
                    top so the playhead circle is never hidden behind
                    a span. Height matches the track height (6 px) so
                    the chips read as the bar's filled segments
                    rather than a separate stripe below it. */}
                <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] z-20">
                  <SegmentSpans segments={segments.filter((s) => s.kind !== 'chapter')} duration={effectiveDuration} />
                </div>
                {/* Chapter ticks layer — taller than the range overlay,
                    full-pointer-events so the tick is clickable. z-20
                    sits above the seek-bar click overlay below so
                    chapter clicks aren't swallowed by the wider hit
                    target. */}
                <div className="absolute inset-x-0 -top-1 h-4 z-20">
                  {segments.filter((s) => s.kind === 'chapter').map((s, i) => {
                    const left = Math.max(0, Math.min(100, (s.start_ms / 1000 / effectiveDuration) * 100));
                    return (
                      <button
                        key={`ch-${i}`}
                        onClick={() => seekTo(s.start_ms / 1000)}
                        title={(() => { const lbl = segmentDisplayLabel(s); return (lbl ? `${lbl} · ` : '') + fmt(s.start_ms / 1000); })()}
                        className="absolute top-0 h-full w-[2px] bg-white/80 hover:bg-white hover:w-[3px] transition-all"
                        style={{ left: `${left}%` }}
                      />
                    );
                  })}
                </div>
              </>
            ) : null}
            {/* Trickplay hover preview. The cue + sprite live behind
                a server-side ?stream= token; we crop the right tile
                out of the sprite using background-image with negative
                background-position. The thumbnail is centered on the
                cursor and clamped to stay inside the seek bar's
                horizontal extent. Whichever segment of the seek bar
                the cursor is over also surfaces the corresponding
                chapter / intro / credits label underneath the time so
                the user knows what they're scrubbing into. */}
            {hover && trickplayCues.length > 0 && playPass ? (() => {
              const cue = findTrickplayCue(trickplayCues, hover.sec);
              if (!cue) return null;
              const bar = seekBarRef.current?.getBoundingClientRect();
              if (!bar) return null;
              const left = Math.max(cue.w / 2, Math.min(bar.width - cue.w / 2, hover.mouseX));
              const seg = segments.find((s) =>
                hover.sec * 1000 >= s.start_ms && hover.sec * 1000 < s.end_ms,
              );
              const segLabel = seg ? segmentDisplayLabel(seg) : '';
              const enc = encodeURIComponent(playPass);
              return (
                <div
                  className="pointer-events-none absolute -translate-x-1/2 bottom-6 z-30 flex flex-col items-center"
                  style={{ left: `${left}px` }}
                >
                  <div
                    className="rounded-md border border-white/20 shadow-2xl bg-black"
                    style={{
                      width: cue.w,
                      height: cue.h,
                      backgroundImage: `url(${trickplayBaseUrl}/${cue.sprite}?stream=${enc})`,
                      backgroundPosition: `-${cue.x}px -${cue.y}px`,
                      backgroundRepeat: 'no-repeat',
                    }}
                  />
                  <div className={`mt-1 px-2 py-0.5 text-xs tabular-nums text-center ${OVER_PICTURE}`}>
                    {segLabel ? <span className="text-chino-muted mr-1">{segLabel} ·</span> : null}
                    {fmt(hover.sec)}
                  </div>
                </div>
              );
            })() : null}
          </div>
          <span className="text-sm tabular-nums w-16">{fmt(effectiveDuration)}</span>
        </div>

        {/* Not the subtitles menu's anchor: the whole bar is, so the menu
            opens above the seek bar (SUBTITLES_MENU). */}
        <div className="flex items-center gap-2 mt-2">
          <button
            onClick={() => userTogglePlay()}
            className={`p-2 ${PICTURE_BUTTON}`}
            title={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          </button>

          <button
            onClick={() => {
              const v = videoRef.current;
              if (v) v.muted = !v.muted;
            }}
            className={`p-2 ${PICTURE_BUTTON}`}
            title={muted ? 'Unmute' : 'Mute'}
          >
            {muted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={onVolume}
            className="hidden md:block w-24 accent-chino-accent"
            aria-label="Volume"
          />

          <div className="flex-1" />

          {/* Audio track switcher — only show when the file actually has
              more than one audio stream (one-track files are typical for
              most movies; multi-track shows up on bilingual releases). */}
          {info?.audio_tracks && info.audio_tracks.length > 1 && (
            <div className="relative">
              <button
                onClick={() => toggleMenu('audio')}
                className={`px-3 py-2 text-xs uppercase tracking-wide ${PICTURE_BUTTON}`}
                title={playingAudio ? `Audio: ${playingAudio.label}` : 'Audio language'}
                aria-label={playingAudio ? `Audio: ${playingAudio.label}` : 'Audio language'}
              >
                {audioChipLabel(playingAudio?.language)}
              </button>
              {audioMenuOpen && (
                <div
                  className="absolute right-0 bottom-full mb-2 min-w-[220px] bg-chino-surface border border-white/10 rounded-lg shadow-xl py-1 z-50"
                  role="menu"
                  aria-label="audio"
                >
                  <AudioChoices rows={audioMenu} picked={(index) => streamAudioIdx === index} onPick={pickAudio} />
                </div>
              )}
            </div>
          )}

          {/* The subtitles menu opens above the whole bar, at its right
              end, within its 16 px sides: never over the seek bar, and
              never past the left edge on a narrow screen. */}
          {subtitlesButton && (
          <div>
            <button
              onClick={() => toggleMenu('captions')}
              className={`p-2 ${listedSubId ? PICTURE_BUTTON_ON : PICTURE_BUTTON}`}
              title="Subtitles"
              aria-haspopup="menu"
              aria-expanded={showCaptionsMenu}
            >
              <Captions className="w-5 h-5" />
            </button>
            {showCaptionsMenu && (
              <div className={SUBTITLES_MENU} role="menu" aria-label="subtitles">
                <SubtitleChoices menu={subMenu} on={listedSubId} onPick={chooseSub} listClass={SUBTITLES_LIST} />
                {/* Cue timing nudge — applies live to the active
                    track(s). Range ±10 s in 0.25 s steps; mutates
                    cue.startTime/endTime so changes survive without
                    re-fetching the VTT. Disabled when no track is
                    active. */}
                <div className="border-t border-white/10 mt-1 px-4 py-2">
                  <div className={`mb-1 ${MENU_HEADER}`}>{MENU_HEADERS.timing}</div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setSubOffsetSec((o) => Math.max(-10, +(o - 0.25).toFixed(2)))}
                      disabled={!activeSub || activeSub.picture || subOffsetSec <= -10}
                      className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 disabled:opacity-40 text-sm"
                      title="Earlier (−0.25s)"
                    >
                      −
                    </button>
                    <span className="flex-1 text-center text-sm tabular-nums">
                      {subOffsetSec > 0 ? '+' : ''}{subOffsetSec.toFixed(2)}s
                    </span>
                    <button
                      onClick={() => setSubOffsetSec((o) => Math.min(10, +(o + 0.25).toFixed(2)))}
                      disabled={!activeSub || activeSub.picture || subOffsetSec >= 10}
                      className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 disabled:opacity-40 text-sm"
                      title="Later (+0.25s)"
                    >
                      +
                    </button>
                    <button
                      onClick={() => setSubOffsetSec(0)}
                      disabled={!activeSub || activeSub.picture || subOffsetSec === 0}
                      className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-mono"
                      title="Back to the subtitle's own timing"
                    >
                      reset
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          )}

          {/* The quality menu: the transcode ladder's rungs, one row per
              name (a 720p original's high and medium are one "Medium
              (720p)"), or a packaged title's Auto and rungs, when there
              are two or more names to choose from. A direct stream, a
              package of one rendition and a ladder of one name have
              nothing to pick - a menu whose clicks change nothing was
              misleading. */}
          {info && (ladderRows(ladder ?? []).length > 1 || packagedMenu) && (
            <div className="relative">
              <button
                onClick={() => toggleMenu('quality')}
                className={`p-2 ${PICTURE_BUTTON}`}
                title={`Quality (${qualityName})`}
              >
                <Settings className="w-5 h-5" />
              </button>
              {qualityMenuOpen && (
                <div
                  className="absolute right-0 bottom-full mb-2 min-w-[240px] bg-chino-surface border border-white/10 rounded-lg shadow-xl py-1 z-50"
                  role="menu"
                  aria-label="quality"
                >
                  <div className={`px-4 pt-2 pb-1 ${MENU_HEADER}`}>{MENU_HEADERS.quality}</div>
                  {packagedMenu
                    ? packagedMenu.map((entry) => (
                        <MenuChoice
                          key={entry.name}
                          picked={chosenPackaged?.name === entry.name}
                          onPick={() => pickPackagedQuality(entry)}
                        >
                          {entry.label}
                          {entry.name === AUTO && onAuto && playingName ? (
                            <span className="text-chino-muted"> · {playingName}</span>
                          ) : null}
                        </MenuChoice>
                      ))
                    : ladderRows(ladder ?? []).map((rung) => (
                        <MenuChoice
                          key={rung.name}
                          picked={chosenRung?.name === rung.name}
                          onPick={() => (chosenRung?.name === rung.name ? setOpenMenu(null) : switchQuality(rung.name, rung.label))}
                        >
                          {rung.label}
                        </MenuChoice>
                      ))}
                </div>
              )}
            </div>
          )}

          {/* Playback speed — purely client-side, no pipeline impact.
              Always available regardless of mode (transcode/copy/
              passthrough/packaged), since playbackRate works on every
              HTMLMediaElement. */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('speed')}
              className={`p-2 ${PICTURE_BUTTON}`}
              title={`Playback speed (${speedName(playbackRate)})`}
              aria-haspopup="menu"
              aria-expanded={speedMenuOpen}
            >
              <Gauge className="w-5 h-5" />
            </button>
            {speedMenuOpen && (
              <div
                className="absolute right-0 bottom-full mb-2 min-w-[180px] bg-chino-surface border border-white/10 rounded-lg shadow-xl py-1 z-50"
                role="menu"
                aria-label="speed"
              >
                <div className={`px-4 pt-2 pb-1 ${MENU_HEADER}`}>{MENU_HEADERS.speed}</div>
                {PLAYBACK_RATES.map((rate) => (
                  <MenuChoice
                    key={rate}
                    picked={playbackRate === rate}
                    onPick={() => {
                      setPlaybackRate(rate);
                      setOpenMenu(null);
                      reportEvent('playback_rate_change', { rate });
                    }}
                  >
                    {speedName(rate)}
                  </MenuChoice>
                ))}
              </div>
            )}
          </div>

          {episodeNav.prev && (
            <button
              onClick={() => goToEpisode(episodeNav.prev!.id, false)}
              className={`p-2 ${PICTURE_BUTTON}`}
              title={`Previous episode: ${episodeNav.prev.code} — ${episodeNav.prev.title}`}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {episodeNav.next && (
            <button
              onClick={() => goToEpisode(episodeNav.next!.id, true)}
              className={`p-2 ${PICTURE_BUTTON}`}
              title={`Next episode: ${episodeNav.next.code} — ${episodeNav.next.title}`}
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}

          {others.offered && (
            <button
              onClick={() => toggleMenu('devices')}
              className={`p-2 max-[479px]:hidden ${PICTURE_BUTTON}`}
              title={DEVICE_WORDS.devices}
              aria-label={DEVICE_WORDS.devices}
              aria-haspopup="dialog"
              aria-expanded={openMenu === 'devices'}
            >
              <MonitorSmartphone className="w-5 h-5" />
            </button>
          )}

          <button
            onClick={() => setInfoOpen(true)}
            className={`p-2 ${PICTURE_BUTTON}`}
            title="Playback info"
          >
            <Info className="w-5 h-5" />
          </button>

          {/* Zoom to fill: the picture covers the screen, its edges cropped
              - only for a title with a pictureArea, where that changes it,
              on a screen wider than tall; pressed again, the whole picture.
              The device remembers it for titles it crops little of
              (lib/pictureFit.ts rememberedFillApplies); on another it holds
              for that title alone. */}
          {picture.fills && (
            <button
              onClick={picture.toggleFill}
              className={`p-2 ${picture.fill ? PICTURE_BUTTON_ON : PICTURE_BUTTON}`}
              title={FILL_SCREEN}
              aria-pressed={picture.fill}
            >
              <ZoomIn className="w-5 h-5" />
            </button>
          )}

          {fullscreenOffered && (
            <button
              onClick={toggleFullscreen}
              className={`p-2 ${PICTURE_BUTTON}`}
              title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            >
              {fullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>
          )}
        </div>
      </div>

      {infoOpen && (
        <PlaybackInfoDialog
          info={info}
          clientCodecs={clientCodecs}
          effectiveMode={effectiveMode}
          streamQuality={streamQuality}
          packagedQuality={chosenPackaged ? qualityName : null}
          qualityName={qualityName}
          playingName={playingName}
          switchHistory={switchHistory}
          videoEl={videoRef.current}
          displayedCurrent={displayedCurrent}
          onClose={() => setInfoOpen(false)}
        />
      )}

      {bugDialog}
    </div>
  );
}

/**
 * A title's extra in the player: /trailer/<itemId>/<extraId>, what a
 * title's Trailer opens when this server plays its trailer
 * (lib/trailers.ts). It reads the title for the extra - its master,
 * play_path, and its name - and plays it in PlayerPage, as a title plays,
 * without what is the title's (lib/playerMode.ts).
 *
 * A title that is not there, or an extra it does not list, says "Trailer
 * not available", with the title's trailer online where it has one (as
 * PlayerPage does for a master that answers 400, 404 or 410); a title that
 * did not load says so, with Try again.
 */
export function ExtraPlayerPage({ itemId, extraId }: { itemId: string; extraId: string }) {
  const { data, status, error, retry } = useItem(itemId);
  const found = data ? findExtra(data.extras, extraId) : null;
  const online = data ? pickTrailer(data.trailers) : null;
  // The same extra whatever refetch of the title brought it (useItem asks
  // again when the catalog changes): the player plays on.
  const extra = useMemo<PlayerExtra | null>(
    () => (data && found ? { ref: found, titleName: data.title, online } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [found?.id, found?.play_path, found?.title, found?.duration_ms, data?.title, online?.url],
  );

  const gone = status === 'not-found' || (status === 'ok' && !!data && !found);
  const unread = status === 'error' && !data;
  // A start of it from another device is told so (lib/deviceStart.ts).
  useEffect(() => {
    if (gone || unread) orderFor(itemId, extraId)?.fail(gone ? 'title_not_found' : 'not_now');
  }, [gone, unread, itemId, extraId]);

  if (gone) return <TrailerNotAvailable online={online} />;
  if (unread) return <CouldntLoadPage what="the trailer" thing="title" error={error} onRetry={retry} />;
  if (!extra) {
    return (
      <div className="fixed inset-0 bg-black text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin" aria-label="Loading" />
      </div>
    );
  }
  return <PlayerPage itemId={itemId} extra={extra} />;
}

/** An extra that is not there: its title, an extra the title does not
 *  list, or a master that answers 400, 404 or 410. */
function TrailerNotAvailable({ online }: { online: TrailerRef | null }) {
  return (
    <StatusPage
      title="trailer not available"
      message="There's no trailer at this address. The link may be wrong, or the trailer has been removed."
      link={onlineLink(online)}
    />
  );
}

/** The title's trailer online, as the link a page offers where the one on
 *  this server is not there or does not play. */
function onlineLink(online: TrailerRef | null | undefined): FailureLink | undefined {
  if (!online?.url) return undefined;
  return {
    href: online.url,
    label: (online.site || '').toLowerCase().includes('youtube') ? 'watch on YouTube' : 'watch online',
    icon: <Youtube className="w-4 h-4" aria-hidden />,
  };
}

/** The same thing elsewhere, opened in a new tab. */
interface FailureLink {
  href: string;
  label: string;
  icon?: ReactNode;
}

/** What the player says when it gave up, and what the viewer can do - for
 *  an extra, also its title's trailer online (`link`). */
/** The give-up's title when every way to play failed: in the mono face,
 *  lowercase, as its buttons beside it. */
const PLAYBACK_FAILED = 'playback failed';

function PlaybackFailure({
  title,
  label,
  reportedId,
  onRetry,
  onBack,
  onReport,
  link,
}: {
  title: string;
  label: string;
  reportedId: number | null;
  onRetry: () => void;
  onBack: () => void;
  /** Absent when the server files no reports: the button is not offered. */
  onReport?: () => void;
  link?: FailureLink;
}) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 text-center">
      <AlertTriangle className="w-10 h-10 text-chino-red mb-3" aria-hidden />
      <h2 className="font-mono text-white text-lg font-medium">{title}</h2>
      <p className="mt-1 text-sm text-chino-muted max-w-md">{label}</p>
      {reportedId != null ? (
        <p className="mt-2 text-xs text-chino-muted">Reported automatically as #{reportedId}.</p>
      ) : null}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={onRetry}
          className="px-5 py-2 bg-chino-accent hover:brightness-110 text-chino-bg font-mono font-medium"
        >
          {TRY_AGAIN}
        </button>
        {link ? (
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-2 bg-chino-surface-2 hover:bg-chino-border-2 text-white font-mono inline-flex items-center gap-2"
          >
            {link.icon}
            {link.label}
          </a>
        ) : null}
        <button
          type="button"
          onClick={onBack}
          className="px-5 py-2 bg-chino-surface-2 hover:bg-chino-border-2 text-white font-mono"
        >
          back
        </button>
        {onReport ? (
          <button
            type="button"
            onClick={onReport}
            className="px-5 py-2 bg-chino-surface-2 hover:bg-chino-border-2 text-white font-mono"
          >
            report a bug
          </button>
        ) : null}
      </div>
    </div>
  );
}

function PlaybackInfoDialog({
  info,
  clientCodecs,
  effectiveMode,
  streamQuality,
  packagedQuality,
  qualityName,
  playingName,
  switchHistory,
  videoEl,
  displayedCurrent,
  onClose,
}: {
  info: PlayInfo | null;
  clientCodecs: { label: string; supported: boolean }[];
  effectiveMode: PlayInfo['mode'];
  streamQuality: Quality;
  /** What a packaged title's quality menu is on ("Auto · Medium (720p)", "Low (480p)"); null without a menu. */
  packagedQuality: string | null;
  /** The quality as the menu names it. */
  qualityName: string;
  /** What plays, by the server's name for it (playingLabel); null until known. */
  playingName: string | null;
  switchHistory: SwitchEntry[];
  videoEl: HTMLVideoElement | null;
  displayedCurrent: number;
  onClose: () => void;
}) {
  // What the server does now: the Original picked again after a move onto
  // the ladder is the original, stream-copied, not a transcode.
  const liveMode: PlayInfo['mode'] =
    effectiveMode === 'transcode' && info && playsOriginal(info.mode, streamQuality) ? info.mode : effectiveMode;
  // The transcode ladder's output, for its rungs only (a packaged rung's
  // name is no transcode rung).
  const spec = isLadderQuality(streamQuality) ? QUALITY_SPEC[streamQuality] : null;
  const modeColor: Record<PlayInfo['mode'], string> = {
    passthrough: 'bg-chino-green/20 text-chino-green border-chino-green/40',
    remux:       'bg-chino-amber/20 text-chino-amber border-chino-amber/40',
    transcode:   'bg-chino-red/20 text-chino-red border-chino-red/40',
    packaged:    'bg-chino-green/20 text-chino-green border-chino-green/40',
  };
  const modeLabel: Record<PlayInfo['mode'], string> = {
    passthrough: 'Passthrough (no transcode)',
    remux:       'Remux (stream-copy, repackaged into MP4)',
    transcode:   'Transcode (re-encoding required)',
    packaged:    'Packaged (pre-segmented CMAF on disk, no ffmpeg)',
  };

  // Recompute the live-state block on every render of the dialog
  // (open=>close cycle). The dialog is short-lived; no need to poll.
  const buffered = videoEl?.buffered;
  let bufferedAheadSec = 0;
  if (buffered && buffered.length > 0 && videoEl) {
    for (let i = 0; i < buffered.length; i++) {
      if (videoEl.currentTime >= buffered.start(i) && videoEl.currentTime <= buffered.end(i)) {
        bufferedAheadSec = buffered.end(i) - videoEl.currentTime;
        break;
      }
    }
  }
  const networkStateNames = ['EMPTY', 'IDLE', 'LOADING', 'NO_SOURCE'];
  const readyStateNames   = ['NOTHING', 'METADATA', 'CURRENT', 'FUTURE', 'ENOUGH'];
  const fmtClock = (ts: number) => {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  };
  return (
    <div
      onClick={onClose}
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/70"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl mx-4 max-h-[85vh] overflow-y-auto rounded-xl bg-chino-surface border border-white/10 shadow-2xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="text-lg font-medium">Playback info</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-white/10" title="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 text-sm">
          {!info ? (
            <p className="text-chino-muted">Probing source file&hellip;</p>
          ) : (
            <>
              <div>
                <div className={`inline-flex items-center px-3 py-1 border ${modeColor[info.mode]}`}>
                  {modeLabel[info.mode]}
                </div>
                <p className="mt-2 text-chino-text">{info.reason}</p>
              </div>

              <div>
                <h3 className="font-medium mb-2">Source file</h3>
                <dl className="grid grid-cols-[8rem_1fr] gap-y-1">
                  <dt className="text-chino-muted">Container</dt>
                  <dd>{info.container || '—'}</dd>
                  <dt className="text-chino-muted">Video</dt>
                  <dd>{info.video_codec || '—'} {info.width > 0 && info.height > 0 ? `(${info.width}×${info.height})` : ''}</dd>
                  <dt className="text-chino-muted">Audio</dt>
                  <dd>{info.audio_codec || '—'}</dd>
                  <dt className="text-chino-muted">Duration</dt>
                  <dd>{info.duration_ms ? fmtDur(info.duration_ms / 1000) : '—'}</dd>
                </dl>
              </div>

              <div>
                <h3 className="font-medium mb-2">Live pipeline</h3>
                <dl className="grid grid-cols-[8rem_1fr] gap-y-1">
                  <dt className="text-chino-muted">Effective mode</dt>
                  <dd>
                    <span className={`inline-flex items-center px-2 py-0.5 border text-xs ${modeColor[liveMode]}`}>
                      {modeLabel[liveMode]}
                    </span>
                  </dd>
                  {liveMode === 'transcode' ? (
                    <>
                      <dt className="text-chino-muted">Quality</dt>
                      <dd>{qualityName}</dd>
                      <dt className="text-chino-muted">Encoder</dt>
                      <dd>
                        {info.encoder === 'h264_nvenc'
                          ? 'h264_nvenc (NVIDIA NVENC, GPU)'
                          : `${info.encoder || 'libx264'} (CPU)`}
                      </dd>
                      {spec ? (
                        <>
                          <dt className="text-chino-muted">Video target</dt>
                          <dd>H.264 High@4.0 · {qualityName} · {info.encoder === 'h264_nvenc' ? `CQ ${22}` : `CRF ${spec.crf}`}</dd>
                          <dt className="text-chino-muted">Audio target</dt>
                          <dd>AAC stereo · {spec.abps}</dd>
                        </>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <dt className="text-chino-muted">Quality</dt>
                      {/* A packaged title by its menu's name, or by what
                          plays; the original played as it is "Original". */}
                      <dd>{liveMode === 'packaged' ? packagedQuality ?? playingName ?? '—' : ORIGINAL}</dd>
                      <dt className="text-chino-muted">Encoder</dt>
                      <dd>None — source bytes pass through unmodified</dd>
                    </>
                  )}
                  <dt className="text-chino-muted">Position</dt>
                  <dd>{fmtDur(displayedCurrent)} / {info.duration_ms ? fmtDur(info.duration_ms / 1000) : '—'}</dd>
                  <dt className="text-chino-muted">Buffered ahead</dt>
                  <dd>{bufferedAheadSec > 0 ? `${bufferedAheadSec.toFixed(1)}s` : '—'}</dd>
                  <dt className="text-chino-muted">Element state</dt>
                  <dd>
                    {videoEl ? `${readyStateNames[videoEl.readyState] ?? '?'} · ${networkStateNames[videoEl.networkState] ?? '?'}` : '—'}
                  </dd>
                </dl>
              </div>

              {switchHistory.length > 0 ? (
                <div>
                  <h3 className="font-medium mb-2">Pipeline switches</h3>
                  <ul className="space-y-1 text-xs font-mono">
                    {switchHistory.slice().reverse().map((e, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <span className="text-chino-muted tabular-nums shrink-0">{fmtClock(e.ts)}</span>
                        <span className={`shrink-0 uppercase tracking-wider w-14 ${
                          e.reason === 'manual'  ? 'text-chino-accent' :
                          e.reason === 'auto'    ? 'text-chino-amber' :
                          e.reason === 'stall'   ? 'text-chino-red' :
                                                    'text-chino-muted'
                        }`}>{e.reason}</span>
                        <span className="text-chino-text">{e.label}</span>
                        {e.detail ? <span className="text-chino-muted">— {e.detail}</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          )}

          <div>
            <h3 className="font-medium mb-2">This browser can decode</h3>
            <ul className="grid grid-cols-2 gap-y-1">
              {clientCodecs.map((c) => (
                <li key={c.label} className="flex items-center gap-2">
                  <span className={`inline-block w-2 h-2 ${c.supported ? 'bg-chino-green' : 'bg-chino-red'}`} />
                  <span className={c.supported ? '' : 'text-chino-muted'}>{c.label}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-chino-muted">
              When the source file uses a codec the browser can't decode, katalog-stream
              re-encodes it on the fly to H.264 + AAC inside a fragmented MP4.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

// Friendly display string for a media segment. katalog stores `label` as
// detector evidence (intro/credit markers, chromaprint xN, silence N.Ns,
// text:<srt cue>) which leaks into the player chrome. Strategy: kind-based
// friendly map first; trust label verbatim only for kind=chapter (genuine
// atom titles) or when the string looks human. Title-case fallback for
// unknown kinds.
const SEGMENT_KIND_LABELS: Record<string, string> = {
  intro: 'Intro',
  credits: 'Credits',
  recap: 'Recap',
  preview: 'Preview',
  sponsor: 'Sponsor',
  commercial: 'Commercial',
  chapter: 'Chapter',
};
const DETECTOR_LABEL_PREFIX_RE = /^(chromaprint|silence|black|text:|no dialogue)\b/i;
const NUMERIC_LABEL_TAG_RE = /^\S+\s+(x\d+|\d+(\.\d+)?s)\b/i;
function segmentDisplayLabel(seg: { kind: string; label?: string }): string {
  const friendlyKind =
    SEGMENT_KIND_LABELS[seg.kind] ||
    (seg.kind ? seg.kind.charAt(0).toUpperCase() + seg.kind.slice(1) : '');
  if (seg.kind === 'chapter' && seg.label && seg.label.trim()) return seg.label.trim();
  const raw = (seg.label || '').trim();
  if (!raw) return friendlyKind;
  if (raw.includes('-')) return friendlyKind;
  if (DETECTOR_LABEL_PREFIX_RE.test(raw)) return friendlyKind;
  if (NUMERIC_LABEL_TAG_RE.test(raw)) return friendlyKind;
  return raw;
}

function fmtDur(s: number): string {
  if (!isFinite(s) || s < 0) return '0:00';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${sec}`;
  return `${m}:${sec}`;
}
