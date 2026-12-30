import { useEffect, useReducer, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Captions,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MonitorSmartphone,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useControlsTitle } from '../hooks/useControlsTitle';
import { devicesSaid, devicesState, onDeviceState } from '../hooks/useDevices';
import { useSendAsk } from '../hooks/useSendAsk';
import { useStreamToken } from '../hooks/useStreamToken';
import { withStreamToken } from '../lib/artwork';
import { STEP_SECONDS, subtitleId, subtitleName } from '../lib/deviceAsks';
import { pressOf, stateWord, titleLine, type AskOutcome, type PlayingDevice } from '../lib/deviceBar';
import { DEVICE_WORDS, barLine, nameOf, volumeName } from '../lib/deviceBarWords';
import {
  askedAudio,
  askedSubtitles,
  episodeLine,
  heardOf,
  markedSubtitle,
  placeOf,
  skipOf,
  titleOf,
  volumeOf,
  type Told,
} from '../lib/deviceControls';
import { laneOf } from '../lib/deviceLane';
import { Remote, leaves, type AskBody, type Control, type Pressed } from '../lib/deviceRemote';
import type { RowDoes } from '../lib/deviceRows';
import { ASK_MS } from '../lib/deviceSend';
import type { Device } from '../lib/devices';
import { failureReason } from '../lib/loadFailure';
import DeviceList from './DeviceList';
import DeviceNotice from './DeviceNotice';
import { DeviceSeek } from './DeviceSeek';
import DeviceTracks from './DeviceTracks';
import { Banner, IconButton, Slider, ncScreen } from './designSystem';
import { FadeImage } from './FadeImage';
import './deviceControls.css';

// The full controls of another of the person's devices
// (spec/chino/casting.md 14.7.4, figures 14.15 to 14.17): everything its
// player can be asked. They are about one device for as long as they are open
// (DeviceBar closes them with it), cover the page as a dialog, and take the
// player's keys.

/** A tab seen again takes its connection anew: it isn't said to have lost the
 *  server for this long. */
const BACK_MS = 2_000;

interface Notice {
  outcome: Exclude<AskOutcome, 'done' | 'silent'>;
  heardAt: number;
}

export default function DeviceControls({
  device,
  lost,
  devices,
  by,
  account,
  chosen,
  onPick,
  onClose,
}: {
  /** The device, as last heard of. */
  device: PlayingDevice;
  /** The server can't be reached. */
  lost: boolean;
  devices: Device[];
  by: string | null;
  account: string;
  chosen: string | null;
  /** A row of the list opened from here was chosen. */
  onPick: (does: RowDoes, device: Device | null) => void;
  onClose: () => void;
}) {
  const send = useSendAsk(account);
  const streamToken = useStreamToken();
  const { playing, can } = device;
  const item = playing.itemId ?? undefined;
  // What an ask or a drag means only where the device still plays it.
  const title = titleOf(playing);
  const read = useControlsTitle(playing.extraId ? null : (playing.itemId ?? null), can);
  const off = lost || !device.connected;
  const now = Date.now();
  const latest = useRef({ device, by, send });
  latest.current = { device, by, send };

  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [told, setTold] = useState<Told | null>(null);
  const [held, setHeld] = useState<{ at: number; until: number } | null>(null);
  // The level the device took, held until it is next heard of.
  const [taken, setTaken] = useState<{ level: number; heardAt: number } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [panel, setPanel] = useState(false);
  const [list, setList] = useState(false);

  const [remote] = useState(() => {
    const made: Remote = new Remote({
      send: async (ask: AskBody) => {
        const { device: d, by: me } = latest.current;
        // As the ask is sent: the answer counts until the device is next heard of.
        const heardAt = devicesState().devices.find((other) => other.ref === d.ref)?.heardAt ?? d.heardAt;
        let after: { state?: unknown; positionSec?: unknown } | undefined;
        const outcome = await latest.current.send(d.ref, ask, me, (body) => (after = body));
        return {
          outcome,
          heardAt,
          positionSec: typeof after?.positionSec === 'number' ? after.positionSec : undefined,
          state: typeof after?.state === 'string' ? after.state : undefined,
        };
      },
      // As the connection last said it, also once these controls are closed
      // and the sound still waits; before it has said anything, as drawn.
      device: () =>
        heardOf(devicesSaid() ? devicesState().devices.find((other) => other.ref === device.ref) : latest.current.device),
      listen: onDeviceState,
      lane: laneOf(device.ref),
      now: () => Date.now(),
      after: (ms, run) => {
        const timer = window.setTimeout(run, ms);
        return () => window.clearTimeout(timer);
      },
      answered: (pressed, reply) => {
        // Word of the device since the ask was sent is newer than its answer.
        const heardAt = reply.heardAt ?? latest.current.device.heardAt;
        const track = pressed.control === 'audio' || pressed.control === 'subtitles';
        if (reply.outcome === 'done') {
          if (reply.positionSec !== undefined && !leaves(pressed.control)) {
            setTold({ positionSec: reply.positionSec, state: reply.state, heardAt, at: Date.now() });
          }
          if (pressed.ask.level !== undefined) setTaken({ level: pressed.ask.level, heardAt });
        } else {
          if (pressed.control === 'volume') setTaken(null);
          // A track the device hasn't got says nothing: the mark stays.
          if (reply.outcome !== 'silent' && !(track && reply.outcome === 'cannot_play')) {
            setNotice({ outcome: reply.outcome, heardAt });
          }
        }
        if (pressed.control === 'seek' && made.asked('seek') === null) setHeld(null);
      },
      changed: redraw,
    });
    return made;
  });
  useEffect(() => () => remote.close(), [remote]);
  // What waits goes by the device's own word (lib/deviceRemote.ts).
  useEffect(() => {
    if (!off) return;
    setHeld(null);
    setTaken(null);
  }, [off]);

  const press = (pressed: Pressed) => {
    if (off) return;
    setNotice(null);
    remote.press(pressed);
  };

  // ---- where the title is -----------------------------------------------------
  const lostAt = useRef<number | null>(null);
  lostAt.current = lost ? (lostAt.current ?? now) : null;
  const place = placeOf(device, told, lostAt.current ?? now);
  const handle = held && now < held.until && remote.busy('seek') ? held.at : null;
  const moving = !off && (told?.heardAt === device.heardAt ? told.state : playing.state) === 'playing';
  useEffect(() => {
    if (!moving) return;
    const tick = window.setInterval(redraw, 1_000);
    return () => window.clearInterval(tick);
  }, [moving]);
  useEffect(() => {
    if (!held) return;
    const over = window.setTimeout(redraw, Math.max(0, held.until - Date.now()));
    return () => window.clearTimeout(over);
  }, [held]);

  const seek = (seconds: number) => {
    if (off) return;
    setHeld({ at: seconds, until: Date.now() + ASK_MS });
    setTold(null);
    press({ control: 'seek', ask: { do: 'seek', positionSec: seconds }, itemId: title });
  };

  // ---- the server ---------------------------------------------------------------
  const seenAt = useRef(0);
  useEffect(() => {
    let timer: number | undefined;
    const seen = () => {
      if (document.visibilityState !== 'visible') return;
      seenAt.current = Date.now();
      window.clearTimeout(timer);
      timer = window.setTimeout(redraw, BACK_MS);
    };
    document.addEventListener('visibilitychange', seen);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', seen);
    };
  }, []);
  const unreachable = lost && now - seenAt.current >= BACK_MS;

  // ---- the volume -------------------------------------------------------------
  const volume = volumeOf(device);
  // A level of the person's own that the device has not said yet.
  const pending = remote.asked('volume')?.level ?? (taken && taken.heardAt === device.heardAt ? taken.level : undefined);
  const level = pending ?? (volume && !volume.muted ? volume.level : 0);
  const setVolume = (to: number) =>
    press({ control: 'volume', ask: { do: 'volume', level: Math.max(0, Math.min(100, Math.round(to))) } });
  const mute = () => volume && press({ control: 'mute', ask: { do: 'volume', muted: !volume.muted } });

  // ---- the buttons ------------------------------------------------------------
  const toggle = pressOf(device);
  const toggleOff = off || !toggle.can;
  const playPause = () => press({ control: 'toggle', ask: { do: toggle.do } });
  const step = (to: 'back' | 'forward') => press({ control: to, ask: { do: to }, itemId: title });
  const episode = (to: 'previous' | 'next') => press({ control: to, ask: { do: to }, itemId: title });
  const skip = skipOf(device);

  // A press asks what the button said as it began: the device may have gone on
  // or changed before it ends.
  const begun = useRef<string | null>(null);
  const pressing = (control: Control, says: string, run: () => void) => ({
    onPointerDown: () => (begun.current = says),
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (!e.repeat) begun.current = says;
      // A held key asks for the next step only once the one before is
      // answered.
      else if (remote.busy(control)) e.preventDefault();
    },
    onClick: () => {
      const on = begun.current;
      begun.current = null;
      // A click without a press before it (assistive tools) is as shown.
      if (on === null || on === says) run();
    },
    'aria-busy': remote.busy(control) || undefined,
  });

  // ---- the tracks -------------------------------------------------------------
  const audio = can.includes('audio') ? askedAudio(read.audio) : [];
  const onId = typeof playing.subtitle === 'string' ? subtitleId(playing.subtitle) : null;
  const subtitles = can.includes('subtitles') ? askedSubtitles(read.subtitleMenu(onId), read.audio.length) : null;
  const tracks = audio.length > 0 || subtitles !== null;
  const audioAsked = remote.asked('audio')?.track ?? undefined;
  const subtitleAsked = remote.asked('subtitles')?.track;

  // ---- the dialog ---------------------------------------------------------------
  const root = useRef<HTMLDivElement>(null);
  const tracksButton = useRef<HTMLButtonElement>(null);
  const devicesButton = useRef<HTMLButtonElement>(null);
  // The page behind doesn't scroll and isn't reached: everything beside the
  // controls is inert while they are open.
  useEffect(() => {
    const dialog = root.current;
    const beside = [...document.body.children].filter((el) => el !== dialog && !el.hasAttribute('inert'));
    beside.forEach((el) => el.setAttribute('inert', ''));
    const page = document.documentElement;
    const overflow = page.style.overflow;
    page.style.overflow = 'hidden';
    dialog?.focus();
    return () => {
      beside.forEach((el) => el.removeAttribute('inert'));
      page.style.overflow = overflow;
    };
  }, []);
  // The focus that was lost - its button is gone or off - comes back into the
  // dialog, or the keys would go to nothing.
  useEffect(() => {
    if (document.activeElement === document.body) root.current?.focus();
  });

  const closePanel = () => {
    setPanel(false);
    tracksButton.current?.focus();
  };

  // The player's keys, with its steps. A focused slider or button keeps its
  // own; with the panel or the list open, the keys are theirs.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (panel) closePanel();
      else if (!list) onClose();
      return;
    }
    if (panel || list) return;
    const on = e.target instanceof Element ? e.target : null;
    const slider = !!on?.matches('input[type="range"]');
    const run = (control: Control, ask: () => void) => {
      e.preventDefault();
      if (!e.repeat || !remote.busy(control)) ask();
    };
    if (e.key === ' ') {
      if (on?.closest('button') || e.repeat) return;
      e.preventDefault();
      if (toggle.can) playPause();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const to = e.key === 'ArrowLeft' ? 'back' : 'forward';
      if (!slider && can.includes(to)) run(to, () => step(to));
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (slider || !volume) return;
      const by = e.key === 'ArrowUp' ? STEP_SECONDS : -STEP_SECONDS;
      // While the device is muted, up is a step over the level it has, which
      // brings the sound back; down asks nothing, as a level would bring it
      // back too.
      const muted = volume.muted && pending === undefined;
      run('volume', () => {
        if (!muted || by > 0) setVolume((muted ? volume.level : level) + by);
      });
    } else if ((e.key === 'm' || e.key === 'M') && !e.repeat && volume) {
      e.preventDefault();
      mute();
    }
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  // A key held down presses once: Enter clicks a button at every repeat, and
  // only the steps go on with one (`pressing`).
  const once = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' && e.repeat && !(e.target as Element).closest('[data-steps]')) e.preventDefault();
  };

  // Tab stays in the dialog. The list keeps its own.
  const trap = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || list) return;
    const within = (panel ? root.current?.querySelector('.cc-panel') : root.current) ?? null;
    const stops = [...(within?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])];
    if (!stops.length) return;
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const past = e.shiftKey ? at <= 0 : at < 0 || at === stops.length - 1;
    if (!past) return;
    e.preventDefault();
    stops[e.shiftKey ? stops.length - 1 : 0].focus();
  };

  const poster = item && streamToken ? withStreamToken(`/api/v1/items/${encodeURIComponent(item)}/poster`, streamToken) : undefined;
  const name = playing.title || null;
  const under = name ? episodeLine(playing.code, read.episodeTitle) : null;
  const shownNotice = notice && devices.find((d) => d.ref === device.ref)?.heardAt === notice.heardAt ? notice : null;
  const spinner = <Loader2 aria-hidden className="cc-mark animate-spin" />;

  const stepButton = (to: 'back' | 'forward', word: string, icon: ReactNode) =>
    can.includes(to) ? (
      <button type="button" data-steps className="cc-button" aria-label={word} title={word} disabled={off} {...pressing(to, `${to} ${title}`, () => step(to))}>
        {remote.busy(to) ? (
          spinner
        ) : (
          <>
            {icon}
            <span aria-hidden className="cc-ten">
              {STEP_SECONDS}
            </span>
          </>
        )}
      </button>
    ) : (
      <span aria-hidden className="cc-button" />
    );
  const episodeButton = (to: 'previous' | 'next', word: string, icon: ReactNode) =>
    can.includes(to) && read[to] ? (
      <button type="button" className="cc-button" aria-label={word} title={word} disabled={off} {...pressing(to, `${to} ${title}`, () => episode(to))}>
        {remote.busy(to) ? spinner : icon}
      </button>
    ) : (
      <span aria-hidden className="cc-button" />
    );

  return createPortal(
    <div
      ref={root}
      className="chino-controls"
      role="dialog"
      aria-modal="true"
      aria-label={titleLine(playing) ?? nameOf(device.name)}
      tabIndex={-1}
      data-nc-screen={ncScreen()}
      onKeyDownCapture={once}
      onKeyDown={trap}
    >
      <div className="cc-tool">
        <button type="button" className="cc-button" aria-label={DEVICE_WORDS.close} title={DEVICE_WORDS.close} onClick={onClose}>
          <ChevronDown aria-hidden className="cc-mark" />
        </button>
        <button
          ref={devicesButton}
          type="button"
          className="cc-button cc-devices"
          aria-label={DEVICE_WORDS.devices}
          title={DEVICE_WORDS.devices}
          aria-haspopup="dialog"
          aria-expanded={list}
          onClick={() => setList(true)}
        >
          <MonitorSmartphone aria-hidden className="cc-mark" />
        </button>
      </div>
      <div className="cc-scroll">
        <div className={name ? 'cc-body' : 'cc-body cc-bare'}>
          {name && (
            <div className="cc-poster">
              <FadeImage key={item ?? ''} src={poster} alt="" fallbackTitle={name} fallbackSmall className="cc-picture" />
            </div>
          )}
          <div className="cc-rest">
            {name && <h2 className="cc-title">{name}</h2>}
            {under && <p className="cc-episode">{under}</p>}
            <p className="cc-device">{barLine(stateWord(device), device.name)}</p>
            <div className="cc-middle">
              {name && place && (
                <DeviceSeek
                  at={handle ?? place.at}
                  length={place.length}
                  segments={read.segments}
                  item={title ?? ''}
                  disabled={off || !can.includes('seek')}
                  busy={remote.busy('seek')}
                  onSeek={seek}
                >
                  {skip && (
                    <button type="button" className="cc-skip" disabled={off} {...pressing('skip', `skip ${skip} ${title}`, () => press({ control: 'skip', ask: { do: 'skip', part: skip }, itemId: title }))}>
                      {remote.busy('skip') && <Loader2 aria-hidden className="cc-skip-loader animate-spin" />}
                      {skip === 'intro' ? DEVICE_WORDS.skipIntro : DEVICE_WORDS.skipRecap}
                    </button>
                  )}
                </DeviceSeek>
              )}
              <div className="cc-steer" dir="ltr">
                {episodeButton('previous', DEVICE_WORDS.previousEpisode, <ChevronLeft aria-hidden className="cc-mark" />)}
                {stepButton('back', DEVICE_WORDS.back, <RotateCcw aria-hidden className="cc-mark" />)}
                <button
                  type="button"
                  className="cc-button cc-toggle"
                  aria-label={DEVICE_WORDS[toggle.do]}
                  title={DEVICE_WORDS[toggle.do]}
                  disabled={toggleOff}
                  {...pressing('toggle', `${toggle.do} ${title}`, playPause)}
                >
                  {remote.busy('toggle') ? (
                    spinner
                  ) : toggle.do === 'play' ? (
                    <Play aria-hidden className="cc-mark fill-current" />
                  ) : (
                    <Pause aria-hidden className="cc-mark fill-current" />
                  )}
                </button>
                {stepButton('forward', DEVICE_WORDS.forward, <RotateCw aria-hidden className="cc-mark" />)}
                {episodeButton('next', DEVICE_WORDS.nextEpisode, <ChevronRight aria-hidden className="cc-mark" />)}
              </div>
            </div>
            <div className="cc-more">
              <span className="cc-cell">
                {tracks && (
                  <IconButton
                    ref={tracksButton}
                    size="lg"
                    label={DEVICE_WORDS.tracks}
                    aria-haspopup="dialog"
                    aria-expanded={panel}
                    aria-busy={remote.busy('audio') || remote.busy('subtitles') || undefined}
                    disabled={off}
                    onClick={() => setPanel((open) => !open)}
                  >
                    <Captions aria-hidden />
                  </IconButton>
                )}
                {panel && tracks && (
                  <DeviceTracks
                    audio={audio}
                    playing={playing.audio}
                    subtitles={subtitles}
                    on={subtitles ? markedSubtitle(subtitles, playing.subtitle) : undefined}
                    askedAudio={audioAsked ?? undefined}
                    askedSubtitle={subtitleAsked === undefined ? undefined : subtitleAsked === null ? null : subtitleId(subtitleAsked)}
                    disabled={off}
                    onAudio={(row) =>
                      press({
                        control: 'audio',
                        ask: { do: 'audio', track: row.name },
                        twin: row.twin === undefined ? undefined : { do: 'audio', track: row.twin },
                        itemId: title,
                      })
                    }
                    onSubtitle={(entry) =>
                      press({ control: 'subtitles', ask: { do: 'subtitles', track: entry ? subtitleName(entry.id) : null }, itemId: title })
                    }
                    onClose={closePanel}
                  />
                )}
              </span>
              {volume && (
                <span className="cc-volume">
                  <IconButton
                    size="lg"
                    label={volumeName(level)}
                    aria-pressed={volume.muted}
                    disabled={off}
                    {...pressing('mute', `mute ${volume.muted}`, () => void mute())}
                  >
                    {remote.busy('mute') ? spinner : volume.muted || level === 0 ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
                  </IconButton>
                  <Slider
                    className="cc-level"
                    min={0}
                    max={100}
                    value={level}
                    after={null}
                    disabled={off}
                    aria-label={DEVICE_WORDS.volume}
                    onChange={(e) => setVolume(Number(e.currentTarget.value))}
                  />
                </span>
              )}
              <span className="cc-cell cc-end">
                {can.includes('stop') && (
                  <IconButton size="lg" label={DEVICE_WORDS.stop} disabled={off} {...pressing('stop', 'stop', () => press({ control: 'stop', ask: { do: 'stop' } }))}>
                    {remote.busy('stop') ? spinner : <Square aria-hidden />}
                  </IconButton>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>
      {unreachable && (
        <div className="shrink-0 border-t border-chino-border p-3">
          <Banner state="error">{failureReason('unreachable')}</Banner>
        </div>
      )}
      {shownNotice && <DeviceNotice inline outcome={shownNotice.outcome} name={device.name} onDismiss={() => setNotice(null)} />}
      {list && (
        <DeviceList
          under
          devices={devices}
          bar={device.ref}
          chosen={chosen}
          onPick={(does, target) => {
            setList(false);
            devicesButton.current?.focus();
            onPick(does, target);
          }}
          onClose={() => {
            setList(false);
            devicesButton.current?.focus();
          }}
        />
      )}
    </div>,
    document.body,
  );
}
