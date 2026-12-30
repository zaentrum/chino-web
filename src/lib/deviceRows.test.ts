import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offersDevices, rowDoes, thisRowDoes, type ListCase } from './deviceRows.ts';
import type { Device, Playing } from './devices.ts';

const device = (ref: string, over: Partial<Device> = {}): Device => ({ ref, name: ref, kind: 'tv', connected: true, can: ['play', 'start'], heardAt: 0, ...over });
const title: Playing = { itemId: 'i1', session: 's1', state: 'playing' };
const tv = device('tv', { playing: title });
const idle = device('idle');
const other = device('other', { playing: { itemId: 'i2', session: 's2' } });
const nothing: ListCase = { about: null, chosen: null };
const during: ListCase = { about: tv, chosen: null };

test('14.C24 a row that plays nothing moves the title that plays, else chooses its device', () => {
  assert.equal(rowDoes(idle, during), 'move');
  assert.equal(rowDoes(idle, nothing), 'choose');
  assert.equal(rowDoes(idle, { about: device('ready'), chosen: 'ready' }), 'choose');
});

test('14.C24 a row without start, or with no connection, is plain', () => {
  for (const d of [device('old', { can: ['play'] }), device('gone', { connected: false })]) {
    assert.equal(rowDoes(d, during), null);
    assert.equal(rowDoes(d, nothing), null);
  }
});

test('14.C24 a row that plays another title turns to it, and the bar’s own row does nothing', () => {
  assert.equal(rowDoes(other, during), 'turn');
  assert.equal(rowDoes(device('plain', { can: [], playing: title }), during), 'turn');
  assert.equal(rowDoes(tv, during), null);
});

test('14.C24 the chosen device that plays nothing is not chosen again', () => {
  assert.equal(rowDoes(idle, { about: null, chosen: 'idle' }), null);
});

test('14.C24 a title the server names no stream of moves nowhere', () => {
  for (const playing of [{ itemId: 'i1' }, { session: 's1' }]) {
    const about = device('tv', { playing });
    assert.equal(rowDoes(idle, { about, chosen: null }), null);
    assert.equal(thisRowDoes({ about, chosen: null }, true), null);
  }
});

test('14.C24 this browser’s row: the title moves here, else the choice ends, else nothing', () => {
  assert.equal(thisRowDoes(during, true), 'here');
  assert.equal(thisRowDoes(during, false), null);
  assert.equal(thisRowDoes({ about: idle, chosen: 'idle' }, true), 'unchoose');
  assert.equal(thisRowDoes(nothing, true), null);
});

test('14.C24 in a player this browser’s row is none, and an idle device takes the title', () => {
  const inPlayer: ListCase = { about: null, chosen: 'idle', inPlayer: true };
  assert.equal(thisRowDoes(inPlayer, true), null);
  assert.equal(rowDoes(idle, inPlayer), 'move');
  // What plays elsewhere is shown, and not chosen without a word.
  assert.equal(rowDoes(other, inPlayer), null);
});

test('14.C24 a player offers the list while another device can start or plays', () => {
  assert.equal(offersDevices([]), false);
  assert.equal(offersDevices([device('old', { can: ['play'] })]), false);
  assert.equal(offersDevices([device('gone', { connected: false })]), false);
  assert.equal(offersDevices([idle]), true);
  assert.equal(offersDevices([device('plays', { can: [], playing: title })]), true);
});
