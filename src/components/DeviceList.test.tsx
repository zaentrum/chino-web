// The list of devices (components/DeviceList.tsx): a row does what it meant as
// it was pressed.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Device } from '../lib/devices';
import DeviceList from './DeviceList';

afterEach(cleanup);

const idle: Device = { ref: 'd_kitchen', name: 'Kitchen TV', kind: 'tv', connected: true, can: ['start'], heardAt: 0, playing: null };
const other: Device = { ref: 'd_bed', name: 'Bedroom TV', kind: 'tv', connected: true, can: ['play', 'start'], heardAt: 0, playing: null };
const plays: Device = { ...other, playing: { itemId: 'i2', session: 's2', title: 'Sintel', state: 'playing' } };

function open() {
  const onPick = vi.fn();
  const list = (devices: Device[]) => <DeviceList devices={devices} bar="d_bed" chosen="d_bed" onPick={onPick} onClose={() => {}} />;
  const view = render(list([idle, other]));
  const row = () => screen.getByRole('button', { name: /Kitchen TV/ });
  // The bar's device begins to play: the idle row now moves that title.
  const turn = () => view.rerender(list([idle, plays]));
  return { onPick, row, turn };
}

test.each([
  ['a pointer', (row: Element) => fireEvent.pointerDown(row)],
  ['Enter', (row: Element) => fireEvent.keyDown(row, { key: 'Enter' })],
  ['space', (row: Element) => fireEvent.keyDown(row, { key: ' ' })],
])('14.C24: pressed with %s as "choose", and another thing by its end: nothing', (_, press) => {
  const s = open();
  press(s.row());
  s.turn();
  fireEvent.click(s.row());
  expect(s.onPick).not.toHaveBeenCalled();
  // Pressed as it is now, it does that.
  press(s.row());
  fireEvent.click(s.row());
  expect(s.onPick).toHaveBeenCalledWith('move', idle);
});

test('14.C24: a click without a press before it is as shown', () => {
  const s = open();
  fireEvent.click(s.row());
  expect(s.onPick).toHaveBeenCalledWith('choose', idle);
});
