// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOT_SERVED, answerLine, servedLabel, type Served, type ServedInfo, type SwitchLine } from './switchHistory.ts';

/** The player's part, as PlayerPage does it: the switch history the
 *  Playback info dialog lists, and each answer of /play/info applied. */
function player() {
  const history: SwitchLine[] = [];
  let served: Served = NOT_SERVED;
  return {
    history,
    answer(title: string, info: ServedInfo) {
      const label = servedLabel(info);
      const line = answerLine(served, title, label);
      served = { title, label };
      if (line) history.push(line);
    },
  };
}

const PACKAGED_HEVC: ServedInfo = { mode: 'packaged', video_codec: 'hevc', container: 'mp4' };
const PACKAGED_AVC: ServedInfo = { mode: 'packaged', video_codec: 'h264', container: 'mp4' };

test('issue 20: three answers for the same title leave one startup line', () => {
  const p = player();
  // The first answer, then two renewals of the sign-in that ask again.
  for (let answer = 0; answer < 3; answer++) p.answer('title-1', PACKAGED_HEVC);
  assert.deepEqual(p.history, [{ label: 'Packaged (HEVC)', reason: 'startup' }]);
});

test('issue 20: a later answer adds a line only where the title is served another way, and the same way again adds none', () => {
  const p = player();
  p.answer('title-1', PACKAGED_HEVC);
  // Asked again for other caps: another rendition.
  p.answer('title-1', PACKAGED_AVC);
  p.answer('title-1', PACKAGED_AVC);
  assert.deepEqual(p.history, [
    { label: 'Packaged (HEVC)', reason: 'startup' },
    { label: '→ Packaged (H264)', reason: 'auto' },
  ]);
  assert.equal(answerLine({ title: 'title-1', label: 'Packaged (H264)' }, 'title-1', 'Packaged (H264)'), null);
});

test('issue 20: the next title\'s first answer is its startup line, though it is served as the title before', () => {
  assert.deepEqual(answerLine(NOT_SERVED, 'title-1', 'Direct (H264)'), { label: 'Direct (H264)', reason: 'startup' });
  assert.deepEqual(answerLine({ title: 'title-1', label: 'Direct (H264)' }, 'title-2', 'Direct (H264)'), {
    label: 'Direct (H264)',
    reason: 'startup',
  });
});

test('the way a title is served, as the dialog names it', () => {
  assert.equal(servedLabel({ mode: 'transcode', video_codec: 'hevc', container: 'matroska' }), 'Transcode (HEVC → H.264)');
  assert.equal(servedLabel({ mode: 'remux', video_codec: 'h264', container: 'matroska' }), 'Remux (matroska → MP4)');
  assert.equal(servedLabel(PACKAGED_HEVC), 'Packaged (HEVC)');
  assert.equal(servedLabel({ mode: 'passthrough', video_codec: 'h264', container: 'mp4' }), 'Direct (H264)');
});

test('issue 20: the player adds an answer\'s line only where the rule says so, and no startup line of its own', () => {
  const src = readFileSync(new URL('../components/PlayerPage.tsx', import.meta.url), 'utf8');
  assert.match(
    src,
    /const served = servedLabel\(j\);\s*const line = answerLine\(servedRef\.current, itemId, served\);\s*servedRef\.current = \{ title: itemId, label: served \};\s*if \(line\) recordSwitch\(line\.label, line\.reason, j\.reason\);/,
  );
  assert.doesNotMatch(src, /recordSwitch\([^)]*'startup'/);
});
