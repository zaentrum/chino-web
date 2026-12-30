import { useCallback } from 'react';
import { stripBase } from '../lib/basepath';
import type { PlayingDevice } from '../lib/deviceBar';
import { chooseDevice, unchooseDevice } from '../lib/deviceHeld';
import { moveOut, type MoveDeps } from '../lib/deviceMove';
import type { RowDoes } from '../lib/deviceRows';
import type { Device } from '../lib/devices';
import { openInPage } from '../lib/openInPage';
import { sessionStore } from './useBarDevices';
import { devicesState } from './useDevices';
import { useSendAsk } from './useSendAsk';

const heardAt = (ref: string) => devicesState().devices.find((d) => d.ref === ref)?.heardAt ?? null;

/** How a `start` is sent and what becomes of its answer. */
export function useMoveDeps(account: string | null): MoveDeps {
  const send = useSendAsk(account);
  return {
    send: (ref, ask, giveUp) => send(ref, ask, devicesState().ref, undefined, giveUp),
    choose: (ref) => chooseDevice(sessionStore(), account, ref),
    heardAt,
  };
}

/** A row of the list was chosen, where the bar or the full controls are about
 *  `about`. While a start is under way no row does anything. */
export function useDevicePick(account: string | null) {
  const deps = useMoveDeps(account);
  return useCallback(
    (does: RowDoes, device: Device | null, about: PlayingDevice | null): void => {
      if (!does || moveOut()) return;
      if (does === 'turn' || does === 'choose') return chooseDevice(sessionStore(), account, device!.ref);
      // This browser's row ends the choice.
      if (does !== 'move') unchooseDevice(sessionStore());
      if (does === 'unchoose' || !about) return;
      // Fetched at the press: nothing of it is in the first load.
      void import('../lib/devicePick').then((pick) => {
        const page = { open: openInPage, here: () => stripBase(window.location.pathname), heardAt, now: () => Date.now() };
        if (does === 'move') void pick.moveTo(deps, device!, about, Date.now());
        else void pick.moveHere(page, about);
      });
    },
    [account, deps],
  );
}
