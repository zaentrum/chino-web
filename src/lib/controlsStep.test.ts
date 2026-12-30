// The controls' step in the browser's history (lib/controlsStep.ts), on a
// history like the browser's: a step back or forward comes later than the call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { controlsHistory, isControlsStep } from './controlsStep.ts';

function browser(start: unknown[] = [null]) {
  const entries = [...start];
  let at = entries.length - 1;
  let pending = 0;
  const history = {
    get state() {
      return entries[at];
    },
    pushState(state: unknown) {
      entries.splice(at + 1, entries.length, state);
      at++;
    },
    back() {
      pending--;
    },
  };
  return {
    history,
    where: () => '/',
    length: () => entries.length,
    at: () => at,
    /** The step asked for arrives. */
    pop(by?: number) {
      at += by ?? pending;
      pending = 0;
    },
    waiting: () => pending,
  };
}

test('14.C20: opened, they are one step on top of the page; closed, one step back, and nothing mounts again', () => {
  const b = browser([{ own: 1 }]);
  const controls = controlsHistory(b.history, b.where);
  for (let i = 0; i < 10; i++) {
    assert.equal(controls.open(), true);
    assert.equal(controls.open(), true);
    assert.equal(b.length(), 2);
    assert.equal(isControlsStep(b.history.state), true);
    assert.equal((b.history.state as { own: number }).own, 1);
    controls.close();
    controls.close();
    assert.equal(b.waiting(), -1);
    b.pop();
    assert.equal(controls.popped(), true);
    assert.equal(b.at(), 0);
    assert.equal(b.waiting(), 0);
  }
});

test("14.C20: the browser's back closes them; forward onto their step is taken back", () => {
  const b = browser();
  const controls = controlsHistory(b.history, b.where);
  controls.open();
  b.pop(-1);
  assert.equal(controls.popped(), true);
  assert.equal(controls.isStep(), false);
  b.pop(1);
  assert.equal(controls.popped(), true);
  assert.equal(b.waiting(), -1);
  b.pop();
  assert.equal(controls.popped(), true);
  assert.equal(b.at(), 0);
});

test("14.C20: they don't open while the step back of closing them is on its way", () => {
  const b = browser();
  const controls = controlsHistory(b.history, b.where);
  controls.open();
  controls.close();
  assert.equal(controls.open(), false);
  b.pop();
  controls.popped();
  assert.equal(controls.open(), true);
});

test('14.C20: a page loaded on their step takes it back', () => {
  const b = browser([null, { 'chino:controls': true }]);
  controlsHistory(b.history, b.where);
  assert.equal(b.waiting(), -1);
});

test('14.C20: a step to another address is the page\'s: it mounts', () => {
  const b = browser();
  let address = '/';
  const controls = controlsHistory(b.history, () => address);
  controls.open();
  address = '/movies';
  b.pop(-1);
  assert.equal(controls.popped(), false);
});
