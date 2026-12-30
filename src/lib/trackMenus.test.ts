// The tracks as the player's menus and the panel of the full controls have them
// (lib/trackMenus.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonEpisodes } from './episodeFiles.ts';
import { mergeSubtitles, webSidecars } from './trackMenus.ts';

test('the sidecars a web player draws, each with its label as its title', () => {
  assert.deepEqual(
    webSidecars([
      { id: 'a', lang: 'eng', url: '/a', label: '  SDH ' },
      { id: 'b', lang: 'ger', url: '/b', format: 'pgs', label: '' },
      { id: 'c', lang: 'fre', url: '/c', format: 'VOBSUB' },
      { id: 'd', lang: 'ita', url: '/d', format: 'dvb_subtitle' },
    ]),
    [
      { id: 'a', lang: 'eng', url: '/a', title: 'SDH' },
      { id: 'b', lang: 'ger', url: '/b', format: 'pgs', title: undefined },
    ],
  );
});

test("one list: the file's own streams first, without pictures or a stream with no index, then the sidecars with the pass", () => {
  const embedded = [
    { index: 2, codec: 'hdmv_pgs_subtitle', language: 'eng' },
    { index: 3, codec: 'subrip', language: '', title: ' Signs ', forced: true },
    { index: undefined as unknown as number, codec: 'subrip', language: 'ger' },
  ];
  const sidecars = [{ id: 'side', lang: 'fre', url: '/s?x=1' }];
  assert.deepEqual(mergeSubtitles('title-1', embedded, sidecars, 'p p'), [
    {
      id: 'emb-3',
      lang: 'und',
      title: 'Signs',
      forced: true,
      url: '/api/v1/items/title-1/play/subtitles/3.vtt?stream=p%20p',
      default: undefined,
      embedded: true,
    },
    { id: 'side', lang: 'fre', url: '/s?x=1&stream=p%20p' },
  ]);
  // Without a pass the file's own streams can't be asked for.
  assert.deepEqual(
    mergeSubtitles('title-1', embedded, sidecars, null).map((s) => s.id),
    ['side'],
  );
});

test("a series' episodes by season, as the player steps through them", () => {
  assert.deepEqual(seasonEpisodes({ seasons: [{ season: 2, episodes: [{ id: 'e', episode_number: 4, title: 'Four', covers: ['e', 'f'] }] }, { season: 3 }] }), [
    { id: 'e', season: 2, episode_number: 4, title: 'Four', coveredBy: undefined, covers: ['e', 'f'], episodeEnd: undefined },
  ]);
  assert.equal(seasonEpisodes({}), null);
  assert.equal(seasonEpisodes(null), null);
});
