// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NO_AUDIO_PICK, answerPicksAudio, personPicked, playerPicked, type AudioPick } from './audioPick.ts';

interface Track {
  index: number;
  language: string;
  default?: boolean;
}

/** The player's part, as PlayerPage does it: the audio that plays, by the
 *  index of its track, and the record of the pick. An answer of /play/info
 *  would start on the file's default track; the person picks in the menu. */
function player() {
  let plays = 0;
  let pick: AudioPick = NO_AUDIO_PICK;
  return {
    get plays() {
      return plays;
    },
    answer(title: string, caps: string, tracks: readonly Track[]) {
      const startsOn = tracks.find((t) => t.default)?.index ?? 0;
      if (!answerPicksAudio(pick, title, caps)) return;
      pick = playerPicked(title, caps);
      plays = startsOn;
    },
    picks(index: number) {
      pick = personPicked(pick);
      plays = index;
    },
  };
}

const CAPS = 'avc,aac';
const TWO_TRACKS: readonly Track[] = [
  { index: 0, language: 'eng' },
  { index: 1, language: 'deu', default: true },
];

test('issue 14: two audio tracks, the default the second; the first is picked; the sign-in renews and /play/info answers again; the first still plays', () => {
  const p = player();
  p.answer('title-1', CAPS, TWO_TRACKS);
  assert.equal(p.plays, 1);
  p.picks(0);
  assert.equal(p.plays, 0);
  // Every renewal asks again, for the same title with the same caps.
  for (let renewal = 0; renewal < 3; renewal++) p.answer('title-1', CAPS, TWO_TRACKS);
  assert.equal(p.plays, 0);
});

test('issue 14: a title\'s first answer picks the audio to start on, and the same answer again picks nothing', () => {
  assert.equal(answerPicksAudio(NO_AUDIO_PICK, 'title-1', CAPS), true);
  const started = playerPicked('title-1', CAPS);
  assert.deepEqual(started, { title: 'title-1', caps: CAPS, byPerson: false });
  assert.equal(answerPicksAudio(started, 'title-1', CAPS), false);
  // Without a pick of the person's either: the answer brings facts only.
  const p = player();
  p.answer('title-1', CAPS, TWO_TRACKS);
  p.answer('title-1', CAPS, [{ index: 0, language: 'eng', default: true }, { index: 1, language: 'deu' }]);
  assert.equal(p.plays, 1);
});

test('issue 14: the first answer for other caps - a source built afresh - picks once more, and not again', () => {
  const started = playerPicked('title-1', 'hvc,avc,aac');
  assert.equal(answerPicksAudio(started, 'title-1', CAPS), true);
  const again = playerPicked('title-1', CAPS);
  assert.equal(answerPicksAudio(again, 'title-1', CAPS), false);
  // The new source's tracks are the ones picked from.
  const p = player();
  p.answer('title-1', 'hvc,avc,aac', TWO_TRACKS);
  assert.equal(p.plays, 1);
  p.answer('title-1', CAPS, [{ index: 0, language: 'eng' }, { index: 1, language: 'eng' }, { index: 2, language: 'deu', default: true }]);
  assert.equal(p.plays, 2);
});

test('issue 14: once the person picked, no answer picks until the title ends - not one for other caps either', () => {
  const theirs = personPicked(playerPicked('title-1', 'hvc,avc,aac'));
  assert.deepEqual(theirs, { title: 'title-1', caps: 'hvc,avc,aac', byPerson: true });
  assert.equal(answerPicksAudio(theirs, 'title-1', 'hvc,avc,aac'), false);
  assert.equal(answerPicksAudio(theirs, 'title-1', CAPS), false);
  const p = player();
  p.answer('title-1', 'hvc,avc,aac', TWO_TRACKS);
  p.picks(0);
  p.answer('title-1', CAPS, TWO_TRACKS);
  p.answer('title-1', CAPS, TWO_TRACKS);
  assert.equal(p.plays, 0);
});

test('issue 14: a pick of the track that plays already is the person\'s too, and a second pick changes nothing more', () => {
  const p = player();
  p.answer('title-1', 'hvc,avc,aac', TWO_TRACKS);
  p.picks(1);
  p.answer('title-1', CAPS, [{ index: 0, language: 'eng', default: true }, { index: 1, language: 'deu' }]);
  assert.equal(p.plays, 1);
  const theirs = personPicked(playerPicked('title-1', CAPS));
  assert.equal(personPicked(theirs), theirs);
});

test('issue 14: the next title starts on its own audio: the pick was for the title before', () => {
  const theirs = personPicked(playerPicked('title-1', CAPS));
  assert.equal(answerPicksAudio(theirs, 'title-2', CAPS), true);
  assert.deepEqual(playerPicked('title-2', CAPS), { title: 'title-2', caps: CAPS, byPerson: false });
  const p = player();
  p.answer('title-1', CAPS, TWO_TRACKS);
  p.picks(0);
  p.answer('title-2', CAPS, TWO_TRACKS);
  assert.equal(p.plays, 1);
});

test('issue 14: the player asks the rule before it sets the audio, with the caps of the answer, and records the person\'s pick', () => {
  const src = readFileSync(new URL('../components/PlayerPage.tsx', import.meta.url), 'utf8');
  // The answer of /play/info, and an extra's description, say what they were asked with.
  assert.match(src, /if \(j\) applyInfo\(j, capsParam\);/);
  assert.match(src, /const applyInfo = \(j: PlayInfo, caps: string\) => \{/);
  // The audio is set from an answer only where the rule says so.
  assert.match(
    src,
    /const picks = answerPicksAudio\(audioPickRef\.current, itemId, caps\);\s*if \(picks\) audioPickRef\.current = playerPicked\(itemId, caps\);\s*if \(picks && picked !== null && picked !== 0\) \{\s*setStreamAudioIdx\(picked\);/,
  );
  // The person's pick is recorded before anything else, the track that plays already too.
  assert.match(
    src,
    /const switchAudio = \(idx: number\) => \{\s*(?:\/\/[^\n]*\s*)*audioPickRef\.current = personPicked\(audioPickRef\.current\);\s*if \(idx === streamAudioIdx\) \{/,
  );
  // Nothing else sets the audio: the start's pick, the person's, and the one
  // kept with the title (11.C56).
  assert.equal(src.match(/setStreamAudioIdx\(/g)?.length, 3);
});
