// What a title starts with for a person who chose nothing, and with Original
// (docs/chino, settings 16.4.9; subtitles 12.C10): lib/audioPick.ts
// startingTrack, lib/subtitles.ts firstSubtitleLanguage.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startingTrack } from './audioPick.ts';
import { firstSubtitleLanguage } from './subtitles.ts';

const tracks = [
  { index: 0, language: 'ger', default: true },
  { index: 1, language: 'eng' },
  { index: 2, language: 'jpn', original: true },
];

test("original plays the track in the title's original language, as /play/info marks it", () => {
  assert.equal(startingTrack(tracks, 'orig'), 2);
});

test('original among several marked: the default one, else the first', () => {
  const two = [{ index: 0, language: 'ger' }, { index: 1, language: 'eng', original: true }, { index: 2, language: 'eng', original: true, default: true }];
  assert.equal(startingTrack(two, 'orig'), 2);
  assert.equal(startingTrack(two.map((t) => ({ ...t, default: false })), 'orig'), 1);
});

test("original where none is marked: the file's default", () => {
  assert.equal(startingTrack(tracks.map((t) => ({ ...t, original: undefined })), 'orig'), 0);
  assert.equal(startingTrack([{ index: 0, language: 'eng' }], 'orig'), null);
});

test("a language: its track, however it is spelt, else the file's default", () => {
  assert.equal(startingTrack(tracks, 'en'), 1);
  assert.equal(startingTrack(tracks, 'deu'), 0);
  assert.equal(startingTrack(tracks, 'fr'), 0);
});

test("the first subtitle language is the browser's where the server offers it, else off", () => {
  assert.equal(firstSubtitleLanguage('de-CH', ['eng', 'ger']), 'de');
  assert.equal(firstSubtitleLanguage('fr-FR', ['eng', 'ger']), 'off');
  assert.equal(firstSubtitleLanguage('zh-TW', ['zh-Hans', 'zh-Hant']), 'zh-Hant');
  assert.equal(firstSubtitleLanguage('zh-CN', ['en', 'zh-Hant']), 'off');
  // A server that names none offers every language; one not asked yet, none.
  assert.equal(firstSubtitleLanguage('fr-FR', []), 'off');
  assert.equal(firstSubtitleLanguage('fr-FR', null), 'off');
  assert.equal(firstSubtitleLanguage(null, []), 'off');
});
