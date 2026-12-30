// What the bar keeps over the web's page loads (spec/chino/casting.md 14.7.2):
// every way to another page loads the app anew, so the next page draws the bar
// at once from what this tab last knew, of the same account and no older than
// the server keeps a device whose connection closed; `hello` then puts it
// right. And the device the person turned the bar to. Both are the tab's own
// (sessionStorage), and go with the account (lib/accountData.ts). No React:
// deviceHeld.test.ts runs it under node --test.

import type { Device } from './devices.ts';
import type { DeviceState } from './deviceTabs.ts';

export const HELD_DEVICES_KEY = 'chino:deviceBar';
export const CHOSEN_DEVICE_KEY = 'chino:deviceChosen';

/** The server keeps a device this long after its connection closed. */
export const HELD_MS = 10_000;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

function read(store: Store, key: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(store?.getItem(key) ?? 'null');
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function write(store: Store, key: string, value: unknown): void {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage off, or full: the next page waits for hello */
  }
}

/** As the page goes: what it knows. A page that heard nothing yet leaves what
 *  the one before held, which runs out by itself. */
export function holdDevices(store: Store, account: string | null, state: DeviceState, now: number): void {
  if (!account || state.ref === null) return;
  write(store, HELD_DEVICES_KEY, { account, at: now, state });
}

/** What the page before knew, and until when it may be shown. */
export function heldDevices(store: Store, account: string | null, now: number): { devices: Device[]; ref: string | null; until: number } | null {
  const held = read(store, HELD_DEVICES_KEY);
  const state = held?.state as Partial<DeviceState> | undefined;
  if (!account || held?.account !== account || typeof held.at !== 'number' || !Array.isArray(state?.devices)) return null;
  const until = held.at + HELD_MS;
  return now >= held.at && now < until ? { devices: state.devices, ref: state.ref ?? null, until } : null;
}

const choosers = new Set<(ref: string | null) => void>();

/** `hear` as the choice changes on this page; returns the call that stops it. */
export function onChoice(hear: (ref: string | null) => void): () => void {
  choosers.add(hear);
  return () => void choosers.delete(hear);
}

export function chooseDevice(store: Store, account: string | null, ref: string): void {
  if (account) write(store, CHOSEN_DEVICE_KEY, { account, ref });
  choosers.forEach((hear) => hear(ref));
}

/** The person ends the choice. */
export function unchooseDevice(store: Store): void {
  try {
    store?.removeItem(CHOSEN_DEVICE_KEY);
  } catch {
    /* storage off */
  }
  choosers.forEach((hear) => hear(null));
}

export function chosenDevice(store: Store, account: string | null): string | null {
  const chosen = read(store, CHOSEN_DEVICE_KEY);
  return account && chosen?.account === account && typeof chosen.ref === 'string' ? chosen.ref : null;
}

/** The choice ends when the chosen device leaves: it doesn't come back with
 *  it. A state the server never greeted, or lost, says nothing of who left. */
export function endChoice(store: Store, account: string | null, state: DeviceState): void {
  const chosen = chosenDevice(store, account);
  if (chosen === null || state.ref === null || state.devices.some((d) => d.ref === chosen)) return;
  unchooseDevice(store);
}
