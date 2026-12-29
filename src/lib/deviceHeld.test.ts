// What the bar keeps over page loads (lib/deviceHeld.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HELD_DEVICES_KEY, HELD_MS, chooseDevice, chosenDevice, endChoice, heldDevices, holdDevices } from './deviceHeld.ts';
import type { Device } from './devices.ts';
import type { DeviceState } from './deviceTabs.ts';

function store() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
}

const TV: Device = { ref: 'd_tv', name: 'Living Room TV', kind: 'tv', connected: true, can: ['pause'], playing: { title: 'Pioneer One' }, heardAt: 1_000 };
const state: DeviceState = { ref: 'd_me', devices: [TV] };

test('14.C18: the next page has what this one knew, for 10 seconds and no longer', () => {
  const s = store();
  holdDevices(s, 'robin', state, 50_000);
  assert.deepEqual(heldDevices(s, 'robin', 50_000), { devices: [TV], ref: 'd_me', until: 60_000 });
  assert.equal(HELD_MS, 10_000);
  assert.ok(heldDevices(s, 'robin', 59_999));
  assert.equal(heldDevices(s, 'robin', 60_000), null);
  // A clock set back since: how old it is can't be told.
  assert.equal(heldDevices(s, 'robin', 49_999), null);
});

test('14.C18: nothing of one account is shown to another, or to none', () => {
  const s = store();
  holdDevices(s, 'robin', state, 0);
  assert.equal(heldDevices(s, 'sam', 1), null);
  assert.equal(heldDevices(s, null, 1), null);
  holdDevices(s, null, state, 0);
  chooseDevice(s, 'robin', 'd_tv');
  assert.equal(chosenDevice(s, 'robin'), 'd_tv');
  assert.equal(chosenDevice(s, 'sam'), null);
  assert.equal(chosenDevice(s, null), null);
});

test('14.C18: a page that heard nothing yet leaves what the one before held', () => {
  const s = store();
  holdDevices(s, 'robin', state, 0);
  holdDevices(s, 'robin', { ref: null, devices: [] }, 5_000);
  assert.deepEqual(heldDevices(s, 'robin', 5_000), { devices: [TV], ref: 'd_me', until: 10_000 });
});

test('14.C18: a choice ends when the chosen device leaves, and doesn\'t come back with it', () => {
  const s = store();
  chooseDevice(s, 'robin', 'd_tv');
  // Still there, or nothing heard of who is.
  endChoice(s, 'robin', state);
  endChoice(s, 'robin', { ref: null, devices: [] });
  assert.equal(chosenDevice(s, 'robin'), 'd_tv');
  endChoice(s, 'robin', { ref: 'd_me', devices: [] });
  assert.equal(chosenDevice(s, 'robin'), null);
  endChoice(s, 'robin', state);
  assert.equal(chosenDevice(s, 'robin'), null);
});

test('14.C18: no storage, and storage that holds something else, show nothing and throw nothing', () => {
  holdDevices(null, 'robin', state, 0);
  assert.equal(heldDevices(null, 'robin', 0), null);
  assert.equal(chosenDevice(null, 'robin'), null);
  const s = store();
  s.setItem(HELD_DEVICES_KEY, 'nothing');
  assert.equal(heldDevices(s, 'robin', 0), null);
  s.setItem(HELD_DEVICES_KEY, JSON.stringify({ account: 'robin', at: 0, state: {} }));
  assert.equal(heldDevices(s, 'robin', 0), null);
  const full = { ...store(), setItem: () => {
    throw new Error('full');
  } };
  holdDevices(full, 'robin', state, 0);
});
