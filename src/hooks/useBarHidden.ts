import { useLayoutEffect, useSyncExternalStore } from 'react';

// The pages that have no bar of the devices (spec/chino/casting.md 14.7.2) and
// share their address's route with pages that have one: zap. A player has a
// route of its own, where the bar isn't mounted.

let hiding = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** While `hide`, no bar. */
export function useHideDeviceBar(hide: boolean): void {
  useLayoutEffect(() => {
    if (!hide) return;
    hiding++;
    changed();
    return () => {
      hiding--;
      changed();
    };
  }, [hide]);
}

export function useDeviceBarHidden(): boolean {
  return useSyncExternalStore(subscribe, () => hiding > 0);
}
