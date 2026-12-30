// What the full controls show of what another device says
// (lib/deviceControls.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { askedAudio, askedSubtitles, episodeLine, markedSubtitle, placeOf, skipOf, titleOf, volumeOf, type Told } from './deviceControls.ts';
import type { PlayingDevice } from './deviceBar.ts';
import type { Playing } from './devices.ts';
import { subtitleEntries, subtitleMenu } from './subtitles.ts';
import { mergeSubtitles, type TrackInfo } from './trackMenus.ts';

const device = (playing: Partial<Playing> = {}, more: Partial<PlayingDevice> = {}): PlayingDevice => ({
  ref: 'd_tv',
  name: 'Living Room TV',
  kind: 'tv',
  connected: true,
  can: ['play', 'pause', 'seek', 'skip', 'volume'],
  heardAt: 1_000,
  playing: { state: 'playing', positionSec: 100, ageMs: 0, durationSec: 1000, rate: 1, ...playing },
  ...more,
});

test("14.C20: the place is counted on between two reports as the bar's line does it", () => {
  assert.deepEqual(placeOf(device(), null, 1_000), { at: 100, length: 1000 });
  assert.deepEqual(placeOf(device(), null, 11_000), { at: 110, length: 1000 });
  assert.deepEqual(placeOf(device({ state: 'paused' }), null, 11_000), { at: 100, length: 1000 });
  assert.equal(placeOf(device({ durationSec: null }), null, 1_000), null);
  assert.equal(placeOf(device({ positionSec: null }), null, 1_000), null);
});

test('14.C20: an answer holds until the device is next heard of', () => {
  const told: Told = { positionSec: 500, state: 'playing', heardAt: 1_000, at: 2_000 };
  assert.deepEqual(placeOf(device(), told, 2_000), { at: 500, length: 1000 });
  assert.deepEqual(placeOf(device(), told, 5_000), { at: 503, length: 1000 });
  assert.deepEqual(placeOf(device(), { ...told, state: 'paused' }, 5_000), { at: 500, length: 1000 });
  assert.deepEqual(placeOf(device({}, { heardAt: 3_000 }), told, 3_000), { at: 100, length: 1000 });
});

test('14.C20: what an ask is tied to: the extra where one plays, else the item', () => {
  assert.equal(titleOf({ itemId: 'item-1', extraId: 'extra-1' }), 'extra-1');
  assert.equal(titleOf({ itemId: 'item-1', extraId: null }), 'item-1');
  assert.equal(titleOf({ itemId: null }), undefined);
});

test('14.C20: the volume only where the device can and says its level', () => {
  assert.deepEqual(volumeOf(device({ volume: 80, muted: false })), { level: 80, muted: false });
  assert.deepEqual(volumeOf(device({ volume: 0, muted: true })), { level: 0, muted: true });
  assert.equal(volumeOf(device({})), null);
  assert.equal(volumeOf(device({ volume: null })), null);
  assert.equal(volumeOf(device({ volume: 80 }, { can: ['play'] })), null);
});

test('14.C20: skip names the intro or the recap that plays, where the device can', () => {
  assert.equal(skipOf(device({ part: 'intro' })), 'intro');
  assert.equal(skipOf(device({ part: 'recap' })), 'recap');
  assert.equal(skipOf(device({ part: 'credits' })), null);
  assert.equal(skipOf(device({ part: null })), null);
  assert.equal(skipOf(device({ part: 'intro' }, { can: ['play'] })), null);
});

test('14.C20: an episode has its code and title under the title, the code alone until the title is read', () => {
  assert.equal(episodeLine('S01E03', 'Alone in the Night'), 'S01E03 · Alone in the Night');
  assert.equal(episodeLine('S01E03', ''), 'S01E03');
  assert.equal(episodeLine(null, 'Sprite Fright'), null);
});

const audio: TrackInfo[] = [
  { index: 0, codec: 'eac3', language: 'eng', channels: 6, group: 'ec3', rendition: 'a0' },
  { index: 1, codec: 'aac', language: 'eng', channels: 2, group: 'ec3', rendition: 'a1' },
  { index: 2, codec: 'aac', language: 'ger', channels: 2, group: 'ec3', rendition: 'a2' },
];

test("14.C20: the audio rows are the player's, those the server names a rendition of", () => {
  assert.deepEqual(
    askedAudio(audio).map((r) => [r.name, r.label, r.detail, r.twin]),
    [
      ['a0', 'English 5.1', 'EAC3 · 5.1', 'a1'],
      ['a1', 'English', 'AAC · Stereo', undefined],
      ['a2', 'German', 'AAC · Stereo', undefined],
    ],
  );
  // A server without the names: no row. One name the server does not take: no row.
  assert.deepEqual(askedAudio(audio.map(({ rendition: _, ...t }) => t)), []);
  assert.deepEqual(
    askedAudio([audio[0], { ...audio[1], rendition: 'a 1' }, audio[2]]).map((r) => [r.name, r.twin]),
    [
      ['a0', undefined],
      ['a2', undefined],
    ],
  );
  // Fewer than two rows: nothing to choose.
  assert.deepEqual(askedAudio([audio[2]]), []);
  assert.deepEqual(askedAudio([audio[0], { ...audio[1], rendition: undefined }]), []);
});

test('14.C20: a 5.1 track has a twin only where the entry right after it is its stereo of the same language', () => {
  const twin = (next: Partial<TrackInfo>) => askedAudio([audio[0], { ...audio[1], ...next }])[0].twin;
  assert.equal(twin({}), 'a1');
  assert.equal(twin({ language: 'ger' }), undefined);
  assert.equal(twin({ channels: 6 }), undefined);
});

test('14.C20: a stereo twin only within one group: none for a 5.1 track of a file that is not packaged', () => {
  assert.equal(askedAudio([audio[0], { ...audio[1], group: 'other' }])[0].twin, undefined);
  assert.equal(askedAudio([audio[0], { ...audio[1], group: undefined }])[0].twin, undefined);
  const source = askedAudio([
    { index: 0, codec: 'ac3', language: 'eng', channels: 6, rendition: 'audio/0' },
    { index: 1, codec: 'aac', language: 'eng', channels: 2, rendition: 'audio/1', title: 'Commentary' },
  ]);
  assert.equal(source[0].twin, undefined);
});

const menuFor = (on: string | null = null) =>
  subtitleMenu(
    subtitleEntries(
      mergeSubtitles(
        'item-1',
        [
          { index: 4, codec: 'subrip', language: 'eng' },
          { index: 5, codec: 'subrip', language: 'ger', forced: true },
        ],
        [{ id: 'side-fr', lang: 'fre', url: '/x' }, { id: 'not a name', lang: 'ita', url: '/y' }],
        '',
      ),
    ),
    { serverLanguages: [], device: 'en', on },
  );

test('14.C20: the subtitle rows are those that can be named; "off" is marked for none and for foreign-language parts', () => {
  const menu = askedSubtitles(menuFor(), 1)!;
  assert.deepEqual(
    [...menu.top, ...menu.more].map((s) => s.id),
    ['emb-4', 'side-fr'],
  );
  assert.equal(markedSubtitle(menu, 'emb:4'), 'emb-4');
  assert.equal(markedSubtitle(menu, 'side-fr'), 'side-fr');
  assert.equal(markedSubtitle(menu, null), null);
  assert.equal(markedSubtitle(menu, 'emb:5'), null);
  assert.equal(markedSubtitle(menu, 's0'), undefined);
  assert.equal(markedSubtitle(menu, undefined), undefined);
});

test('14.C20: no subtitles menu where the player would offer none', () => {
  const none = subtitleMenu([], { serverLanguages: [] });
  assert.equal(askedSubtitles(none, 1), null);
  assert.notEqual(askedSubtitles(none, 2), null);
});
