// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetProbe, maySound, PROBE_MS, probeStart, silentWav, startOffered, wantsPressOnElement } from './maySound.ts';

function element(play: () => Promise<void>) {
  const done: string[] = [];
  return {
    done,
    make: () => ({ src: '', play, pause: () => void done.push('pause'), removeAttribute: () => void done.push('remove'), load: () => void done.push('load') }),
  };
}

const refusal = () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));

test('14.C24: half a second of silence that a browser takes for a sound', () => {
  const bytes = Buffer.from(silentWav().split(',')[1], 'base64');
  assert.equal(bytes.length, 4044);
  assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
  assert.equal(bytes.readUInt32LE(24), 8000);
  assert.ok(bytes.subarray(44).every((b) => b === 128));
});

test('14.C24: a page may start with sound unless the browser says NotAllowedError, and the element goes', async () => {
  const yes = element(async () => {});
  assert.equal(await maySound(yes.make), true);
  assert.deepEqual(yes.done, ['pause', 'remove', 'load']);
  assert.equal(await maySound(element(refusal).make), false);
  assert.equal(await maySound(element(() => Promise.reject(new Error('cannot decode'))).make), true);
});

test('14.C24: a browser that says nothing refuses nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const answer = maySound(element(() => new Promise(() => {})).make);
  t.mock.timers.tick(PROBE_MS);
  assert.equal(await answer, true);
});

test('14.C24: where the press must be on the element, start is offered only once silence played by itself', async () => {
  assert.equal(wantsPressOnElement('Apple Computer, Inc.'), true);
  assert.equal(wantsPressOnElement('Google Inc.'), false);
  assert.equal(wantsPressOnElement(''), false);
  forgetProbe();
  assert.equal(startOffered(false), true);
  assert.equal(startOffered(true), false);
  assert.equal(await probeStart(false, async () => true), false);
  assert.equal(await probeStart(true, async () => true), true);
  assert.equal(startOffered(true), true);
  // Asked once a page.
  assert.equal(await probeStart(true, async () => false), false);
  forgetProbe();
  assert.equal(await probeStart(true, async () => false), false);
  assert.equal(startOffered(true), false);
  forgetProbe();
});
