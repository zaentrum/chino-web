// What the bar and the list say of a person's other devices (lib/deviceBar.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { barDevice, listOrder, outcomeOf, pressOf, progress, stateWord, titleLine, type PlayingDevice } from './deviceBar.ts';
import { askNotice, barLine } from './deviceBarWords.ts';
import type { Device, Playing } from './devices.ts';

test("14.C18: the lines of 14.10, a device's name as it is, and one for a device without a name", () => {
  assert.equal(barLine('playing', 'Living Room TV'), 'playing on Living Room TV');
  assert.equal(barLine('paused', 'Living Room TV'), 'paused on Living Room TV');
  assert.equal(barLine('loading', 'Living Room TV'), 'loading on Living Room TV');
  assert.equal(barLine('no connection', 'Living Room TV'), 'no connection to Living Room TV');
  assert.equal(barLine('playing', ' '), 'playing on the device');
  assert.equal(askNotice('no_answer', 'Living Room TV'), "Living Room TV doesn't answer.");
  assert.equal(askNotice('cannot_play', 'Living Room TV'), "Living Room TV can't play this title.");
  assert.equal(askNotice('needs_click', 'Firefox on Linux'), 'Firefox on Linux needs a click first.');
  assert.equal(askNotice('no_answer', ''), "The device doesn't answer.");
});

const device = (ref: string, name: string, playing: Playing | null = null, more: Partial<Device> = {}): Device => ({
  ref,
  name,
  kind: 'tv',
  connected: true,
  can: ['play', 'pause'],
  playing,
  heardAt: 1_000,
  ...more,
});
const at = (startedAt: string, state = 'playing'): Playing => ({ title: 'Pioneer One', state, startedAt });
const playing = (p: Playing, more: Partial<Device> = {}) => device('d_tv', 'Living Room TV', p, more) as PlayingDevice;

test('14.C18: the bar is about the device that began last, or the one chosen while it plays', () => {
  const tv = device('d_tv', 'Living Room TV', at('2026-11-15T18:00:00Z'));
  const phone = device('d_phone', "Alex's phone", at('2026-11-15T18:05:00Z', 'paused'));
  const tablet = device('d_tablet', "Alex's tablet");
  assert.equal(barDevice([], null), null);
  assert.equal(barDevice([tablet], null), null);
  assert.equal(barDevice([tv, phone, tablet], null)?.ref, 'd_phone');
  assert.equal(barDevice([tv, phone, tablet], 'd_tv')?.ref, 'd_tv');
  // The chosen one plays nothing any more, or has left.
  assert.equal(barDevice([tv, phone, tablet], 'd_tablet')?.ref, 'd_phone');
  assert.equal(barDevice([phone], 'd_tv')?.ref, 'd_phone');
});

test('14.C18: the list has the bar device first, then the others by name', () => {
  const list = [
    device('d_c', 'bedroom TV'),
    device('d_tv', 'Living Room TV', at('2026-11-15T18:00:00Z')),
    device('d_b', "Alex's tablet"),
    device('d_a', "Alex's phone"),
    device('d_e', "Alex's phone"),
  ];
  assert.deepEqual(
    listOrder(list, 'd_tv').map((d) => d.ref),
    ['d_tv', 'd_a', 'd_e', 'd_b', 'd_c'],
  );
  assert.deepEqual(
    listOrder(list, null).map((d) => d.ref),
    ['d_a', 'd_e', 'd_b', 'd_c', 'd_tv'],
  );
});

test('14.C18: what a device does, in the words of 14.10', () => {
  assert.equal(stateWord(playing(at('', 'playing'))), 'playing');
  assert.equal(stateWord(playing(at('', 'paused'))), 'paused');
  assert.equal(stateWord(playing(at('', 'loading'))), 'loading');
  assert.equal(stateWord(playing(at('', 'playing'), { connected: false })), 'no connection');
});

test("14.C18: an episode's code stands after its title; no title, no line", () => {
  assert.equal(titleLine({ title: 'Pioneer One' }), 'Pioneer One');
  assert.equal(titleLine({ title: 'Pioneer One', code: 'S01E03' }), 'Pioneer One — S01E03');
  assert.equal(titleLine({ title: null, code: 'S01E03' }), null);
  assert.equal(titleLine({}), null);
});

test('14.C18: the line counts a title that plays on from what was told', () => {
  const p: Playing = { state: 'playing', positionSec: 100, durationSec: 1_000, ageMs: 2_000, rate: 2 };
  // 2 s old as it was told, at 1 000; 4 s later it is 6 s further, twice as fast.
  assert.equal(progress(playing(p), 5_000), 0.112);
  assert.equal(progress(playing({ ...p, state: 'paused' }), 5_000), 0.1);
  // No connection to the device: the line stands where that word left it,
  // however long it has been.
  assert.equal(progress(playing(p, { connected: false }), 5_000), 0.104);
  assert.equal(progress(playing(p, { connected: false }), 500_000), 0.104);
  assert.equal(progress(playing({ ...p, rate: null, ageMs: null }), 1_000), 0.1);
  assert.equal(progress(playing(p), 10_000_000), 1);
  assert.equal(progress(playing({ ...p, positionSec: null }), 5_000), null);
  assert.equal(progress(playing({ ...p, durationSec: 0 }), 5_000), null);
  assert.equal(progress(playing({ ...p, durationSec: null }), 5_000), null);
});

test('14.C18: the button plays what is paused and pauses the rest, where the device can', () => {
  assert.deepEqual(pressOf(playing(at('', 'paused'))), { do: 'play', can: true });
  assert.deepEqual(pressOf(playing(at('', 'loading'))), { do: 'pause', can: true });
  assert.deepEqual(pressOf(playing(at('', 'paused'), { can: ['pause'] })), { do: 'play', can: false });
  assert.deepEqual(pressOf(playing(at(''), { can: [] })), { do: 'pause', can: false });
  assert.deepEqual(pressOf(playing(at(''), { connected: false })), { do: 'pause', can: false });
});

test('14.C18: what an answer to a press comes to', () => {
  assert.equal(outcomeOf(200, null), 'done');
  assert.equal(outcomeOf(409, 'cannot_play'), 'cannot_play');
  assert.equal(outcomeOf(409, 'needs_click'), 'needs_click');
  assert.equal(outcomeOf(409, 'not_now'), 'silent');
  assert.equal(outcomeOf(409, 'session_ended'), 'silent');
  assert.equal(outcomeOf(429, null), 'silent');
  assert.equal(outcomeOf(404, null), 'no_answer');
  assert.equal(outcomeOf(504, null), 'no_answer');
  assert.equal(outcomeOf(500, null), 'no_answer');
});
