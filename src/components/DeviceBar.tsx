import { useEffect, useReducer, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { Loader2, MonitorSmartphone, Pause, Play } from 'lucide-react';
import { oidcUserManager } from '../auth/oidc';
import { tabMayWrite } from '../auth/tabAccount';
import { useStreamToken } from '../hooks/useStreamToken';
import { sessionStore, useBarDevices } from '../hooks/useBarDevices';
import { useDeviceBarHidden } from '../hooks/useBarHidden';
import { withStreamToken } from '../lib/artwork';
import { barDevice, pressOf, progress, stateWord, titleLine, type AskOutcome, type PlayingDevice } from '../lib/deviceBar';
import { DEVICE_WORDS, barLine } from '../lib/deviceBarWords';
import { chooseDevice, chosenDevice } from '../lib/deviceHeld';
import { sendAsk } from '../lib/deviceSend';
import type { Device } from '../lib/devices';
import { loadLater } from '../lib/loadLater';
import { subjectOf } from '../lib/streamTokenCache';
import { FadeImage } from './FadeImage';

// The bar of what plays on another of the person's devices
// (spec/chino/casting.md 14.7.2, figures 14.9 and 14.11): at the foot of every
// page but the player's and zap's. The list and the banner are not in the
// app's first load: they are fetched as soon as the bar stands, and again at a
// press where that failed (lib/loadLater.ts). A tap on the bar itself opens
// nothing yet (14.C20).

const list = loadLater(() => import('./DeviceList'));
const banner = loadLater(() => import('./DeviceNotice'));

// The buttons, their marks and the gaps are sized in pixels: they don't grow
// with the text, which keeps its room on a phone at 200 %.
const BUTTON = 'flex h-[48px] w-[48px] shrink-0 items-center justify-center disabled:opacity-40';
const MARK = 'h-[24px] w-[24px]';

export function DeviceBar() {
  const hidden = useDeviceBarHidden();
  const { account, devices, ref } = useBarDevices();
  const [chosen, setChosen] = useState(() => chosenDevice(sessionStore(), account));
  // A choice ends when the chosen device leaves, and doesn't come back with it.
  // Only a list the server told says who left.
  if (chosen !== null && ref !== null && !devices.some((d) => d.ref === chosen)) setChosen(null);
  const bar = barDevice(devices, chosen);
  if (!bar || hidden) return null;
  return (
    <Bar
      bar={bar}
      devices={devices}
      by={ref}
      account={account}
      onChoose={(next) => {
        chooseDevice(sessionStore(), account, next);
        setChosen(next);
      }}
    />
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
  devices,
  by,
  account,
  onChoose,
}: {
  bar: PlayingDevice;
  devices: Device[];
  by: string | null;
  account: string | null;
  onChoose: (ref: string) => void;
}) {
  const auth = useAuth();
  const bearer = useRef<string | undefined>(undefined);
  bearer.current = auth.isAuthenticated ? auth.user?.access_token : undefined;
  const streamToken = useStreamToken();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  // One ask at a time for a device.
  const out = useRef(new Set<string>());
  // What the button showed as a press on it began, which device and what it
  // asks of it: both can change before the press ends (the bar turns, the
  // device pauses by itself), and then nothing is asked.
  const begun = useRef<{ ref: string; do: string } | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [said, setSaid] = useState<Said | null>(null);

  useEffect(() => {
    void list.load().then(redraw);
    void banner.load().then(redraw);
  }, []);
  const DeviceList = list.get();
  const DeviceNotice = banner.get();

  // The line goes on while the title plays.
  const state = bar.playing.state;
  useEffect(() => {
    if (state !== 'playing') return;
    const tick = window.setInterval(redraw, 1_000);
    return () => window.clearInterval(tick);
  }, [state]);

  const press = pressOf(bar);
  const send = async () => {
    const { ref, name } = bar;
    if (!press.can || out.current.has(ref)) return;
    // Word of the device newer than this takes a banner away, also where it
    // comes before the answer does.
    const heardAt = bar.heardAt;
    out.current.add(ref);
    setSaid(null);
    redraw();
    void banner.load().then(redraw);
    const may = () => {
      const token = bearer.current;
      return token && tabMayWrite(token) ? token : undefined;
    };
    const outcome = await sendAsk(
      {
        fetch: (url, init) => fetch(url, init),
        bearer: may,
        renewBearer: async () => {
          const held = may();
          const next = (await oidcUserManager()?.signinSilent())?.access_token;
          return held && next && next !== held && subjectOf(next) === account ? next : undefined;
        },
      },
      ref,
      press.do,
      by,
    );
    out.current.delete(ref);
    redraw();
    if (outcome !== 'done' && outcome !== 'silent') {
      setSaid({ ref, name, outcome, heardAt });
    }
  };

  const title = titleLine(bar.playing);
  const item = bar.playing.itemId;
  const poster = item && streamToken ? withStreamToken(`/api/v1/items/${encodeURIComponent(item)}/poster`, streamToken) : undefined;
  const at = progress(bar, Date.now());
  const pressing = out.current.has(bar.ref);
  const notice = said && devices.find((d) => d.ref === said.ref)?.heardAt === said.heardAt ? said : null;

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
        <FadeImage
          key={item ?? ''}
          src={poster}
          alt=""
          fallbackTitle={bar.playing.title ?? ''}
          fallbackSmall
          className="chino-device-poster aspect-[2/3] h-full shrink-0 object-cover"
        />
        <div className="min-w-0 flex-1 pe-[8px] ps-[16px]">
          {title && <p className="m-0 truncate text-sm font-medium text-chino-fg">{title}</p>}
          <p className="m-0 truncate text-xs text-chino-muted">{barLine(stateWord(bar), bar.name)}</p>
        </div>
        <button
          ref={opener}
          type="button"
          aria-label={DEVICE_WORDS.devices}
          title={DEVICE_WORDS.devices}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setOpen(true);
            void list.load().then((here) => (here ? redraw() : setOpen(false)));
          }}
          className={`${BUTTON} text-chino-accent`}
        >
          <MonitorSmartphone aria-hidden className={MARK} />
        </button>
        <button
          type="button"
          aria-label={DEVICE_WORDS[press.do]}
          title={DEVICE_WORDS[press.do]}
          aria-busy={pressing || undefined}
          disabled={!press.can}
          onPointerDown={() => (begun.current = { ref: bar.ref, do: press.do })}
          onKeyDown={(e) => {
            if (!e.repeat) begun.current = { ref: bar.ref, do: press.do };
          }}
          onClick={() => {
            const on = begun.current;
            begun.current = null;
            // A click without a press before it (assistive tools) is as shown.
            if (on === null || (on.ref === bar.ref && on.do === press.do)) void send();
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
      </section>
      {open && DeviceList && (
        <DeviceList
          devices={devices}
          bar={bar.ref}
          onChoose={(ref) => {
            onChoose(ref);
            setOpen(false);
            opener.current?.focus();
          }}
          onClose={() => {
            setOpen(false);
            opener.current?.focus();
          }}
        />
      )}
    </>
  );
}
