import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react';
import { Loader2, MonitorSmartphone, Pause, Play } from 'lucide-react';
import { useStreamToken } from '../hooks/useStreamToken';
import { sessionStore, useBarDevices } from '../hooks/useBarDevices';
import { useDeviceBarHidden } from '../hooks/useBarHidden';
import { useDevicePick } from '../hooks/useDevicePick';
import { devicesState, onDeviceState } from '../hooks/useDevices';
import { useSendAsk } from '../hooks/useSendAsk';
import { withStreamToken } from '../lib/artwork';
import { browserControlsHistory } from '../lib/controlsStep';
import { barDevice, plays, pressOf, progress, stateWord, titleLine, type AskOutcome, type PlayingDevice } from '../lib/deviceBar';
import { DEVICE_WORDS, barLine } from '../lib/deviceBarWords';
import { chosenDevice, onChoice } from '../lib/deviceHeld';
import { laneOf } from '../lib/deviceLane';
import { dismissStart, onStarting, startingNow, startSaid, type Starting } from '../lib/deviceMove';
import type { RowDoes } from '../lib/deviceRows';
import type { Device } from '../lib/devices';
import { loadLater } from '../lib/loadLater';
import { deviceMovesOffered } from '../lib/runtimeConfig';
import { FadeImage } from './FadeImage';

// The bar of what plays on another of the person's devices
// (spec/chino/casting.md 14.7.2, figures 14.9 and 14.11): at the foot of every
// page but the player's and zap's. A press on it anywhere but on its two
// buttons opens the full controls of its device (14.7.4). The list, the banner
// and the controls are not in the app's first load: they are fetched as soon as
// the bar stands, and again at a press where that failed (lib/loadLater.ts).

const list = loadLater(() => import('./DeviceList'));
const banner = loadLater(() => import('./DeviceNotice'));
const controls = loadLater(() => import('./DeviceControls'));

// The buttons, their marks and the gaps are sized in pixels: they don't grow
// with the text, which keeps its room on a phone at 200 %. The buttons stand
// over the part of the bar that opens the controls.
const BUTTON = 'relative flex h-[48px] w-[48px] shrink-0 items-center justify-center disabled:opacity-40';
const MARK = 'h-[24px] w-[24px]';

// A key held down presses once: Enter clicks a button at every repeat.
const once = (e: KeyboardEvent) => {
  if (e.key === 'Enter' && e.repeat) e.preventDefault();
};

export function DeviceBar() {
  const hidden = useDeviceBarHidden();
  const { account, devices, ref, gone } = useBarDevices();
  const [chosen, setChosen] = useState(() => chosenDevice(sessionStore(), account));
  useEffect(() => onChoice(setChosen), []);
  // A choice ends when the chosen device leaves, and doesn't come back with it.
  // Only a list the server told says who left.
  if (chosen !== null && ref !== null && !devices.some((d) => d.ref === chosen)) setChosen(null);
  const bar = barDevice(devices, chosen);
  const pick = useDevicePick(account);
  const starting = useSyncExternalStore(onStarting, startingNow);
  const startNotice = useSyncExternalStore(onStarting, startSaid);
  // A device that didn't answer and is heard of again takes its banner away,
  // and so does its leaving.
  const told =
    startNotice &&
    (startNotice.outcome !== 'no_answer' || devices.find((d) => d.ref === startNotice.ref)?.heardAt === startNotice.heardAt)
      ? startNotice
      : null;
  // Chosen, with nothing playing anywhere.
  const ready = bar || starting || !deviceMovesOffered() ? null : (devices.find((d) => d.ref === chosen) ?? null);
  const [, redrawNotice] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (told) void banner.load().then(redrawNotice);
  }, [told]);
  const Notice = banner.get();

  // The full controls: of one device, for one account, for as long as they are
  // open. They close when it has nothing playing any more or leaves, and with
  // the account: a press never reaches a device the person didn't look at.
  const [opened, setOpened] = useState<{ ref: string; account: string } | null>(null);
  // Their device as last heard of, which they keep while the server can't be
  // reached.
  const last = useRef<PlayingDevice | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const heard = opened ? devices.filter(plays).find((d) => d.ref === opened.ref) : undefined;
  if (heard) last.current = heard;
  const over = opened !== null && (gone || hidden || account !== opened.account || (ref !== null && !heard));
  const device = opened && !over && last.current?.ref === opened.ref ? last.current : null;

  const close = () => {
    setOpened(null);
    browserControlsHistory().close();
  };
  const open = (target: string) => {
    const found = devices.filter(plays).find((d) => d.ref === target);
    if (!found || !account || !browserControlsHistory().open()) return;
    last.current = found;
    setOpened({ ref: target, account });
    void controls.load().then((here) => (here ? redraw() : close()));
  };
  useEffect(() => {
    if (over) close();
  }, [over]);
  // The browser's back took their step away.
  useEffect(() => {
    const back = () => {
      if (!browserControlsHistory().isStep()) setOpened(null);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  // Closed, the focus is on the bar again.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !opened) opener.current?.focus();
    wasOpen.current = opened !== null;
  }, [opened]);

  // A row of the list opened from the controls.
  const pickOver = (about: PlayingDevice, does: RowDoes, target: Device | null) => {
    if (does === 'turn') {
      const found = devices.filter(plays).find((d) => d.ref === target?.ref);
      if (!found || !account) return;
      pick(does, found, about);
      last.current = found;
      setOpened({ ref: found.ref, account });
      return;
    }
    setOpened(null);
    const go = () => pick(does, target, about);
    // The player opens on the page's own step, not on the controls' one.
    if (does === 'here' && browserControlsHistory().isStep()) window.addEventListener('popstate', go, { once: true });
    else go();
    browserControlsHistory().close();
  };

  const Controls = controls.get();
  return (
    <>
      {(bar || ready || starting) && !hidden && (
        <Bar
          bar={bar}
          ready={ready}
          starting={starting}
          chosen={chosen}
          devices={devices}
          by={ref}
          account={account}
          opener={opener}
          onOpen={open}
          onPick={pick}
          onPress={dismissStart}
        />
      )}
      {told && !hidden && Notice && <Notice outcome={told.outcome} name={told.name} onDismiss={dismissStart} />}
      {opened && device && Controls && (
        <Controls
          key={opened.ref}
          device={device}
          lost={ref === null}
          devices={devices}
          by={ref}
          account={opened.account}
          chosen={chosen}
          onPick={(does, target) => pickOver(device, does, target)}
          onClose={close}
        />
      )}
    </>
  );
}

interface Said {
  ref: string;
  name: string;
  outcome: Exclude<AskOutcome, 'done' | 'silent'>;
  /** When the device had last been heard of as the press was made: newer word
   *  of it takes the banner away, and so does its leaving. */
  heardAt: number;
}

function Bar({
  bar,
  ready,
  starting,
  chosen,
  devices,
  by,
  account,
  opener,
  onOpen,
  onPick,
  onPress,
}: {
  /** The device the bar is about, with its title; null where nothing plays. */
  bar: PlayingDevice | null;
  /** The chosen device, where nothing plays. */
  ready: Device | null;
  /** A title that is being loaded on another device. */
  starting: Starting | null;
  chosen: string | null;
  devices: Device[];
  by: string | null;
  account: string | null;
  opener: RefObject<HTMLButtonElement>;
  onOpen: (ref: string) => void;
  onPick: (does: RowDoes, target: Device | null, about: PlayingDevice | null) => void;
  /** A press of the bar's button: what was said before is over. */
  onPress: () => void;
}) {
  const sendAsk = useSendAsk(account);
  const streamToken = useStreamToken();
  const [open, setOpen] = useState(false);
  const devicesButton = useRef<HTMLButtonElement>(null);
  // Pressed and not answered yet, waiting for its turn included.
  const out = useRef(new Set<string>());
  // What a press that waits leaves, where the bar goes before its turn.
  const waits = useRef(new Set<() => void>());
  useEffect(() => () => waits.current.forEach((leave) => leave()), []);
  const latest = useRef({ bar, by });
  latest.current = { bar, by };
  // The title and the line: of what is being loaded, else of the bar's device.
  const playing = starting?.playing ?? bar?.playing ?? null;
  // What the button showed as a press on it began, which device and what it
  // asks of it: both can change before the press ends (the bar turns, the
  // device pauses by itself), and then nothing is asked. The controls open for
  // the device the bar was about as the press began.
  const begun = useRef<{ ref: string; do: string } | null>(null);
  const onBar = useRef<string | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [said, setSaid] = useState<Said | null>(null);

  useEffect(() => {
    void list.load().then(redraw);
    void banner.load().then(redraw);
    void controls.load();
  }, []);
  const DeviceList = list.get();
  const DeviceNotice = banner.get();

  // The line goes on while the title plays.
  const state = playing?.state;
  useEffect(() => {
    if (state !== 'playing') return;
    const tick = window.setInterval(redraw, 1_000);
    return () => window.clearInterval(tick);
  }, [state]);

  const press = bar ? pressOf(bar) : null;
  const send = () => {
    if (!bar || !press) return;
    const { ref, name } = bar;
    const act = press.do;
    if (!press.can || out.current.has(ref)) return;
    out.current.add(ref);
    setSaid(null);
    onPress();
    redraw();
    void banner.load().then(redraw);
    // One ask of a device is out at a time, over the whole page
    // (lib/deviceLane.ts). A press that has to wait asks only where the button
    // still says the same as its turn comes, and is given up as soon as a word
    // of the device says it no longer does.
    const lane = laneOf(ref);
    const says = (d: Device | null | undefined) => !!d && d.ref === ref && plays(d) && pressOf(d).do === act && pressOf(d).can;
    let unhear = () => {};
    const leave = () => {
      unhear();
      lane.leave(turn);
      waits.current.delete(leave);
    };
    const over = () => {
      out.current.delete(ref);
      redraw();
    };
    const giveUp = () => {
      leave();
      over();
    };
    const turn = () => {
      const { bar: now, by: me } = latest.current;
      if (!says(now)) return giveUp();
      leave();
      const release = lane.take();
      // Word of the device newer than the ask takes a banner away, also where
      // it comes before the answer does.
      const heardAt = now!.heardAt;
      void sendAsk(ref, { do: act }, me).then((outcome) => {
        release();
        over();
        if (outcome !== 'done' && outcome !== 'silent') setSaid({ ref, name, outcome, heardAt });
      });
    };
    if (!lane.out) return turn();
    waits.current.add(leave);
    lane.wait(turn);
    unhear = onDeviceState(() => {
      if (!says(devicesState().devices.find((d) => d.ref === ref))) giveUp();
    });
  };

  const title = playing ? titleLine(playing) : null;
  const line = starting
    ? barLine('loading', starting.name)
    : bar
      ? barLine(stateWord(bar), bar.name)
      : barLine('ready', ready!.name);
  const item = playing?.itemId;
  const poster = item && streamToken ? withStreamToken(`/api/v1/items/${encodeURIComponent(item)}/poster`, streamToken) : undefined;
  // While it loads elsewhere the line stands where it was.
  const stands = starting && ({ connected: false, heardAt: 0, playing: starting.playing } as PlayingDevice);
  const at = stands ? progress(stands, 0) : bar ? progress(bar, Date.now()) : null;
  const pressing = !!bar && out.current.has(bar.ref);
  const notice = said && devices.find((d) => d.ref === said.ref)?.heardAt === said.heardAt ? said : null;
  const about = (
    <>
      <FadeImage
        key={item ?? ''}
        src={poster}
        alt=""
        fallbackAs="span"
        fallbackTitle={playing?.title ?? ''}
        fallbackSmall
        className="chino-device-poster block aspect-[2/3] h-full shrink-0 object-cover"
      />
      <span className="block min-w-0 flex-1 pe-[8px] ps-[16px]">
        {title && <span className="block truncate text-sm font-medium text-chino-fg">{title}</span>}
        <span className="block truncate text-xs text-chino-muted">{line}</span>
      </span>
    </>
  );

  return (
    <>
      {notice && DeviceNotice && <DeviceNotice outcome={notice.outcome} name={notice.name} onDismiss={() => setSaid(null)} />}
      <section
        aria-label={DEVICE_WORDS.devices}
        className="chino-device-bar fixed inset-x-0 bottom-[var(--chino-tabs-clear)] z-40 flex h-16 items-center border-t border-chino-border bg-chino-surface md:h-[4.5rem]"
      >
        {at !== null && (
          <div aria-hidden data-device-line className="absolute inset-x-0 -top-px h-[3px] bg-chino-border-2">
            <div className="h-full bg-chino-accent" style={{ width: `${(at * 100).toFixed(2)}%` }} />
          </div>
        )}
        {bar ? (
          <button
            ref={opener}
            type="button"
            aria-label={title ? `${title}, ${line}` : line}
            aria-haspopup="dialog"
            onPointerDown={() => (onBar.current = bar.ref)}
            onKeyDown={(e) => {
              once(e);
              if (!e.repeat) onBar.current = bar.ref;
            }}
            onClick={() => {
              const on = onBar.current ?? bar.ref;
              onBar.current = null;
              onOpen(on);
            }}
            className="chino-device-open chino-focus-inset flex h-full min-w-0 flex-1 items-center text-start after:absolute after:inset-0"
          >
            {about}
          </button>
        ) : (
          <div className="flex h-full min-w-0 flex-1 items-center">{about}</div>
        )}
        <button
          ref={devicesButton}
          type="button"
          aria-label={DEVICE_WORDS.devices}
          title={DEVICE_WORDS.devices}
          aria-haspopup="dialog"
          aria-expanded={open}
          onKeyDown={once}
          onClick={() => {
            setOpen(true);
            void list.load().then((here) => (here ? redraw() : setOpen(false)));
          }}
          className={`${BUTTON} text-chino-accent`}
        >
          <MonitorSmartphone aria-hidden className={MARK} />
        </button>
        {bar && press && (
          <button
            type="button"
            aria-label={DEVICE_WORDS[press.do]}
            title={DEVICE_WORDS[press.do]}
            aria-busy={pressing || undefined}
            disabled={!press.can || !!starting}
            onPointerDown={() => (begun.current = { ref: bar.ref, do: press.do })}
            onKeyDown={(e) => {
              once(e);
              if (!e.repeat) begun.current = { ref: bar.ref, do: press.do };
            }}
            onClick={() => {
              const on = begun.current;
              begun.current = null;
              // A click without a press before it (assistive tools) is as shown.
              if (on === null || (on.ref === bar.ref && on.do === press.do)) send();
            }}
            className={`${BUTTON} me-[8px] text-chino-fg md:me-[16px]`}
          >
            {pressing ? (
              <Loader2 aria-hidden className={`${MARK} animate-spin`} />
            ) : press.do === 'play' ? (
              <Play aria-hidden className={`${MARK} fill-current`} />
            ) : (
              <Pause aria-hidden className={`${MARK} fill-current`} />
            )}
          </button>
        )}
      </section>
      {open && DeviceList && (
        <DeviceList
          devices={devices}
          bar={bar?.ref ?? ready?.ref ?? null}
          chosen={chosen}
          onPick={(does, target) => {
            onPick(does, target, bar);
            setOpen(false);
            devicesButton.current?.focus();
          }}
          onClose={() => {
            setOpen(false);
            devicesButton.current?.focus();
          }}
        />
      )}
    </>
  );
}
