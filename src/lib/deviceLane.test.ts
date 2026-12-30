// One ask out at a time for each device (lib/deviceLane.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { laneOf, newLane } from './deviceLane.ts';

test('14.C20: those that wait are told in the order they began to, until one takes the lane', () => {
  const lane = newLane();
  const told: string[] = [];
  let release = () => {};
  const passes = () => void told.push('passes');
  const takes = () => {
    told.push('takes');
    release = lane.take();
  };
  const next = () => void told.push('next');
  const answered = lane.take();
  assert.equal(lane.out, true);
  lane.wait(passes);
  lane.wait(takes);
  lane.wait(next);
  // Waiting again keeps the place.
  lane.wait(passes);
  answered();
  assert.deepEqual(told, ['passes', 'takes']);
  assert.equal(lane.out, true);
  release();
  assert.deepEqual(told, ['passes', 'takes', 'next']);
  assert.equal(lane.out, false);
});

test('14.C20: one that left is not told', () => {
  const lane = newLane();
  const told: string[] = [];
  const turn = () => void told.push('turn');
  const answered = lane.take();
  lane.wait(turn);
  lane.leave(turn);
  answered();
  assert.deepEqual(told, []);
});

test('14.C20: a device has its own lane, the same one for the whole page', () => {
  assert.equal(laneOf('d_tv'), laneOf('d_tv'));
  assert.notEqual(laneOf('d_tv'), laneOf('d_tablet'));
});

test('14.C24 a stop asks what yields to it to give way, once, and nothing that took itself back', () => {
  const lane = newLane();
  const gave: string[] = [];
  lane.yields(() => gave.push('start'));
  lane.yields(() => gave.push('taken back'))();
  lane.stopping();
  lane.stopping();
  assert.deepEqual(gave, ['start']);
});
