// What choosing a row of the list of devices does (spec/chino/casting.md
// 14.7.3): a row is a button only where it does something. No React:
// deviceRows.test.ts runs it under node --test.

import { plays } from './deviceBar.ts';
import type { Device, Playing } from './devices.ts';

export type RowDoes =
  /** The bar and the full controls turn to it: it plays another title. Not in
   *  a player. */
  | 'turn'
  /** The title moves there. */
  | 'move'
  /** It is chosen: the next title starts on it. */
  | 'choose'
  /** This browser's row: the title moves here. */
  | 'here'
  /** This browser's row: the choice ends. */
  | 'unchoose'
  | null;

export interface ListCase {
  /** The device the bar, or the full controls, are about; null in a player. */
  about: Device | null;
  /** The device the person chose. */
  chosen: string | null;
  /** The list is a player's: this browser's title is the one that moves. */
  inPlayer?: boolean;
}

export const movable = (p: Playing | null | undefined): boolean => !!p?.itemId && !!p.session;

/** Whether a start can be asked of the device. */
export const takesStart = (d: Device): boolean => d.connected && d.can.includes('start');

/** A row of another device. */
export function rowDoes(d: Device, c: ListCase): RowDoes {
  if (d.ref === c.about?.ref) return null;
  // A player has no bar to turn: the row only shows what plays there.
  if (plays(d)) return c.inPlayer ? null : 'turn';
  if (!takesStart(d)) return null;
  if (c.inPlayer) return 'move';
  // While a title plays it moves, where the server says which stream it is.
  if (c.about?.playing) return movable(c.about.playing) ? 'move' : null;
  return d.ref === c.chosen ? null : 'choose';
}

/** This browser's row. `moves`: the server moves titles. */
export function thisRowDoes(c: ListCase, moves: boolean): RowDoes {
  if (c.inPlayer) return null;
  if (moves && movable(c.about?.playing)) return 'here';
  return c.chosen ? 'unchoose' : null;
}

/** Whether a player offers the list: another device is there that can start a
 *  title, or already plays something. */
export const offersDevices = (devices: readonly Device[]): boolean => devices.some((d) => takesStart(d) || plays(d));
