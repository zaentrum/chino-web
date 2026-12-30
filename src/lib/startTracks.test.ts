// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startAudio, withEac3 } from './startTracks.ts';
import type { TrackInfo } from './trackMenus.ts';

const track = (index: number, rendition: string, language: string, more: Partial<TrackInfo> = {}) =>
  ({ index, rendition, language, ...more }) as TrackInfo;

const stereo = track(0, 'a0', 'eng', { channels: 2, group: 1 });
const german = track(1, 'a1', 'ger', { channels: 2, group: 2 });
const surround = track(2, 'a2', 'ger', { channels: 6, group: 3 });
const french = track(3, 'a3', 'fre', { channels: 2, group: 4 });
const twin = track(4, 'a4', 'fre', { channels: 6, group: 4 });

test('14.C24: the track of that name, else its stereo twin, else its language, else the own choice', () => {
  assert.equal(startAudio([stereo, german], 'a1'), 1);
  // A 5.1 track this browser is not given: its twin of the same group, not
  // the first track of its language.
  const talked = track(5, 'a5', 'fre', { channels: 2, group: 9 });
  assert.equal(startAudio([stereo, talked, french], 'a4', [stereo, talked, french, twin]), 3);
  // No twin: a track of its language.
  assert.equal(startAudio([stereo, german], 'a2', [stereo, german, surround]), 1);
  assert.equal(startAudio([stereo], 'a2', [stereo, surround]), null);
  assert.equal(startAudio([stereo, german], 'a9'), null);
  assert.equal(startAudio([stereo, german], 'a9', [stereo, german]), null);
});

test('14.C24: the second look asks as a browser that decodes E-AC-3', () => {
  assert.equal(withEac3('hvc,aac'), 'hvc,aac,eac3');
  assert.equal(withEac3('eac3'), 'eac3');
  assert.equal(withEac3(''), 'eac3');
});
