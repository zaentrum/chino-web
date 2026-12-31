// The picks kept with a resume point (spec/chino/playback.md 11.C56). Run
// with: node --test src/lib/trackPicks.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { saveProgress, type PlayerWriter } from './playerWrites.ts';
import { audioPickOf, pickedAudio, pickedSubtitle, readTrackPicks, subtitlePickOf } from './trackPicks.ts';

const sub = (id: string, lang: string, extra: Partial<{ sdh: boolean; forced: boolean; title: string; tag: string }> = {}) =>
  ({ id, lang, tag: lang, sdh: false, forced: false, ...extra });

test('11.C56: an audio pick is a language and a kind, never an index or a name', () => {
  assert.deepEqual(audioPickOf({ index: 3, language: 'ger' }), { language: 'de', commentary: false, described: false });
  assert.deepEqual(audioPickOf({ index: 0, commentary: true }), { language: 'und', commentary: true, described: false });
  const tracks = [
    { index: 0, language: 'eng' },
    { index: 1, language: 'ger', commentary: true },
    { index: 2, language: 'ger', described: true },
    // A 5.1 track is listed before its stereo twin.
    { index: 3, language: 'ger' },
    { index: 4, language: 'ger' },
  ];
  const de = { language: 'de', commentary: false, described: false };
  assert.equal(pickedAudio(tracks, de), 3);
  assert.equal(pickedAudio(tracks, { ...de, commentary: true }), 1);
  assert.equal(pickedAudio(tracks, { ...de, described: true }), 2);
  assert.equal(pickedAudio(tracks, { ...de, language: 'fr' }), null);
  assert.equal(pickedAudio([], de), null);
});

test('11.C56: a subtitle pick is found by language and kind', () => {
  const entries = [
    sub('a', 'eng', { tag: 'en' }),
    sub('b', 'eng', { tag: 'en', sdh: true }),
    sub('c', 'eng', { tag: 'en', title: 'English Commentary' }),
    sub('d', 'chi', { tag: 'zh-Hans' }),
    sub('e', 'chi', { tag: 'zh-Hant' }),
  ];
  const of = (language: string, kind = {}) => ({ language, sdh: false, forced: false, commentary: false, ...kind });
  assert.deepEqual(subtitlePickOf(entries[1]), of('en', { sdh: true }));
  assert.deepEqual(subtitlePickOf(null), { language: 'off' });
  assert.equal(pickedSubtitle(entries, of('en', { sdh: true })), 'b');
  assert.equal(pickedSubtitle(entries, of('en', { commentary: true })), 'c');
  assert.equal(pickedSubtitle(entries, of('en')), 'a');
  assert.equal(pickedSubtitle(entries, of('zh-Hant')), 'e');
  assert.equal(pickedSubtitle(entries, of('zh')), 'd');
  assert.equal(pickedSubtitle(entries, of('en', { forced: true })), null);
  assert.equal(pickedSubtitle(entries, of('de')), null);
});

test('11.C56: a language keeps its script or region; the very tag first, a plain one takes any, two others none', () => {
  const de = { commentary: false, described: false };
  assert.equal(audioPickOf({ index: 0, language: 'pt-BR' }).language, 'pt-BR');
  assert.equal(audioPickOf({ index: 0, language: 'zh-Hant' }).language, 'zh-Hant');
  assert.equal(audioPickOf({ index: 0, language: 'por' }).language, 'pt');
  const tracks = [
    { index: 0, language: 'pt-PT' },
    { index: 1, language: 'por' },
    { index: 2, language: 'pt-BR' },
  ];
  assert.equal(pickedAudio(tracks, { ...de, language: 'pt-BR' }), 2);
  assert.equal(pickedAudio(tracks, { ...de, language: 'pt' }), 1);
  assert.equal(pickedAudio([tracks[0], tracks[2]], { ...de, language: 'pt' }), 0);
  assert.equal(pickedAudio([tracks[1]], { ...de, language: 'pt-BR' }), 1);
  assert.equal(pickedAudio([tracks[0]], { ...de, language: 'pt-BR' }), null);
  const kind = { sdh: false, forced: false, commentary: false };
  assert.equal(pickedSubtitle([sub('s', 'chi', { tag: 'zh-Hans' })], { ...kind, language: 'zh-Hant' }), null);
});

test('11.C56: an answer without tracks, as an older server gives, is no pick', () => {
  assert.equal(readTrackPicks(undefined), null);
  assert.equal(readTrackPicks({}), null);
  assert.deepEqual(readTrackPicks({ subtitle: { language: 'off' } }), { subtitle: { language: 'off' } });
});

test('11.C56: a save carries the picks, and no tracks where there are none', () => {
  const bodies: unknown[] = [];
  const w: PlayerWriter = { mayWrite: () => true, send: async (_, init) => void bodies.push(JSON.parse(String(init.body))) };
  saveProgress(w, 't', 'title-1', 60, 600, { tracks: {} });
  saveProgress(w, 't', 'title-1', 60, 600, { tracks: { subtitle: { language: 'off' } } });
  assert.deepEqual(bodies, [
    { position_sec: 60, duration_sec: 600 },
    { position_sec: 60, duration_sec: 600, tracks: { subtitle: { language: 'off' } } },
  ]);
});
