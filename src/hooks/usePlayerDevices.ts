import { useEffect, useReducer, useSyncExternalStore } from 'react';
import { askNotice } from '../lib/deviceBarWords';
import { chosenDevice } from '../lib/deviceHeld';
import { dismissStart, onStarting, startElsewhere, startingNow, startSaid } from '../lib/deviceMove';
import { offersDevices, type RowDoes } from '../lib/deviceRows';
import type { StartAsk } from '../lib/deviceSend';
import type { Device } from '../lib/devices';
import { loadLater } from '../lib/loadLater';
import { deviceMovesOffered } from '../lib/runtimeConfig';
import { sessionStore, useBarDevices } from './useBarDevices';
import { useDevicePick, useMoveDeps } from './useDevicePick';

// The player's button **devices** (spec/chino/casting.md 14.7.7): the list,
// and a row that takes this title away. The player plays on until the server
// asks it to hand over.

/** How long what a failed move says stands in the player. */
const SAID_MS = 6_000;

const list = loadLater(() => import('../components/DeviceList'));

/** The title of this player, as a `start` says it; null while it has no
 *  session to move. */
export type PlayerTitle = () => Omit<StartAsk, 'do'> | null;

export function usePlayerDevices(itemId: string, extraId: string | null, title: PlayerTitle, shownTitle: string, open: boolean) {
  const { account, devices } = useBarDevices();
  const deps = useMoveDeps(account);
  const pick = useDevicePick(account);
  const starting = useSyncExternalStore(onStarting, startingNow);
  const said = useSyncExternalStore(onStarting, startSaid);
  const offered = deviceMovesOffered() && offersDevices(devices);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (offered) void list.load().then(redraw);
  }, [offered]);
  useEffect(() => {
    if (open) void list.load().then(redraw);
  }, [open]);
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(dismissStart, SAID_MS);
    return () => window.clearTimeout(timer);
  }, [said]);

  const moving = starting && starting.playing.itemId === itemId && (starting.playing.extraId ?? null) === extraId ? starting.name : null;

  return {
    offered,
    devices,
    chosen: chosenDevice(sessionStore(), account),
    List: list.get(),
    /** The device this title is being moved to. */
    moving,
    said: said ? askNotice(said.outcome, said.name) : null,
    onPick(does: RowDoes, device: Device | null): void {
      if (does !== 'move') return pick(does, device, null);
      const ask = title();
      if (!ask || !device) return;
      void startElsewhere(deps, device, { do: 'start', ...ask }, {
        itemId,
        extraId,
        title: shownTitle,
        positionSec: ask.positionSec,
        state: 'loading',
        session: ask.session,
      });
    },
  };
}
