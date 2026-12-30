import { useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { tabMayWrite } from '../auth/tabAccount';
import type { PagePress } from '../lib/devicePick';
import { chosenDevice } from '../lib/deviceHeld';
import { laneOf } from '../lib/deviceLane';
import { dismissStart, moveOut, say } from '../lib/deviceMove';
import { takesStart } from '../lib/deviceRows';
import { serverSubtitleLanguages } from '../lib/subtitles';
import { deviceMovesOffered } from '../lib/runtimeConfig';
import { sessionStore, useBarDevices } from './useBarDevices';
import { deviceCaps } from './useDeviceCaps';
import { useMoveDeps } from './useDevicePick';
import { holdSettings } from './usePlaybackSettings';
import { useSendAsk } from './useSendAsk';

// **play**, **resume** and **start over** on a title's page while a device is
// chosen (spec/chino/casting.md 14.7.3): they start there.

/** How long the title's tracks are waited for; after it, the other device
 *  takes its own choice. */
const TRACKS_MS = 3_000;

async function read<T>(url: string, token: string, signal: AbortSignal): Promise<T | null> {
  const r = await fetch(url, { signal, headers: { Authorization: `Bearer ${token}` } });
  return r.ok ? ((await r.json()) as T) : null;
}

async function tracksOf(itemId: string, token: string) {
  const { chosenTracks } = await import('../lib/chosenTracks');
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), TRACKS_MS);
  const settings = holdSettings();
  const item = `/api/v1/items/${encodeURIComponent(itemId)}`;
  try {
    const [info, sidecars, languages] = await Promise.all([
      read<Parameters<typeof chosenTracks>[1]['info']>(`${item}/play/info?${new URLSearchParams({ caps: deviceCaps() })}`, token, limit.signal),
      read<Parameters<typeof chosenTracks>[1]['sidecars']>(`${item}/subtitles`, token, limit.signal).catch(() => null),
      serverSubtitleLanguages(async () => {
        const r = await fetch('/api/v1/subtitles/languages', { signal: limit.signal, headers: { Authorization: `Bearer ${token}` } });
        return { status: r.status, body: r.ok ? await r.json().catch(() => null) : null };
      }),
    ]);
    return chosenTracks(itemId, {
      info,
      sidecars,
      settings: settings(languages),
      serverLanguages: languages ?? [],
      browserLang: navigator.languages?.[0] ?? navigator.language ?? null,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function useChosenStart() {
  const auth = useAuth();
  const { account, devices, ref } = useBarDevices();
  const deps = useMoveDeps(account);
  const send = useSendAsk(account);
  const [busy, setBusy] = useState<string | null>(null);

  return {
    /** The button that is waited on. */
    busy,
    /** true: the press is the chosen device's. false: play here, as ever. */
    press(button: string, press: PagePress): boolean {
      if (!deviceMovesOffered()) return false;
      const chosen = chosenDevice(sessionStore(), account);
      const device = devices.find((d) => d.ref === chosen);
      const token = auth.user?.access_token;
      if (!device?.connected || !token || !tabMayWrite(token)) return false;
      const has = !press.over && device.playing?.itemId === press.itemId && !device.playing.extraId;
      // Never an ask the device says it can't do.
      if (has ? !device.can.includes('play') : !takesStart(device)) return false;
      // A second press does nothing until the first is answered.
      if (moveOut() || busy) return true;
      setBusy(button);
      // In the device's one queue, behind an ask that is out.
      // A press that did nothing says so, as the bar's button does.
      const play = (to: string) =>
        new Promise<void>((done) => {
          dismissStart();
          const lane = laneOf(to);
          const turn = () => {
            lane.leave(turn);
            const release = lane.take();
            void send(to, { do: 'play' }, ref).then((outcome) => {
              release();
              if (outcome !== 'done' && outcome !== 'silent') say({ ref: to, name: device.name, outcome, heardAt: deps.heardAt(to) });
              done();
            });
          };
          if (lane.out) lane.wait(turn);
          else turn();
        });
      void import('../lib/devicePick')
        .then((pick) => pick.startOnChosen({ ...deps, play, chosen: () => chosenDevice(sessionStore(), account), tracks: (id) => tracksOf(id, token) }, device, press))
        .finally(() => setBusy(null));
      return true;
    },
  };
}
