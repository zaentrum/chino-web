import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chosenTracks, type TrackSources } from './chosenTracks.ts';

const audio = [
  { index: 0, language: 'eng', rendition: 'a0', default: true },
  { index: 1, language: 'ger', rendition: 'a1' },
];
const sidecar = (id: string, lang: string) => ({ id, lang, format: 'vtt', url: `/s/${id}`, label: '' });
const sources = (over: Partial<TrackSources> = {}): TrackSources => ({
  info: { audio_tracks: audio, subtitle_tracks: [] },
  sidecars: { subtitles: [sidecar('s_en', 'en'), sidecar('s_de', 'de')] },
  settings: { audio: { preferredLang: '' }, subtitles: { preferredLang: 'de' } },
  serverLanguages: [],
  browserLang: 'en',
  ...over,
});

test('14.C24 the tracks this browser would take, by their names', () => {
  // English audio, German subtitles wanted: both named.
  assert.deepEqual(chosenTracks('i1', sources()), { audio: 'a0', subtitle: 's_de' });
  // The audio setting's language: its track, and no subtitle in that language.
  const german = sources({ settings: { audio: { preferredLang: 'de' }, subtitles: { preferredLang: 'de' } } });
  assert.deepEqual(chosenTracks('i1', german), { audio: 'a1', subtitle: null });
});

test('14.C24 a track without a name a server takes is left out, not sent', () => {
  const unnamed = sources({ info: { audio_tracks: [{ index: 0, language: 'eng' }] } });
  assert.deepEqual(chosenTracks('i1', unnamed), { subtitle: 's_de' });
  const odd = sources({ sidecars: { subtitles: [sidecar('has space', 'de')] } });
  assert.deepEqual(chosenTracks('i1', odd), { audio: 'a0' });
});

test('14.C24 what couldn’t be read is the other device’s own choice', () => {
  assert.deepEqual(chosenTracks('i1', sources({ info: null })), {});
  assert.deepEqual(chosenTracks('i1', sources({ sidecars: null })), { audio: 'a0' });
});
