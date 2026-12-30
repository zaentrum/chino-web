// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// What another device asks of the player, against controls that only write
// down what was pressed, and what the beat says of the player.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAsk,
  type Ask,
} from './devices.ts';
import {
  fittingName,
  fullReport,
  obeyAsk,
  renditionFolder,
  subtitleId,
  subtitleName,
  type AskedControls,
  type BeatFacts,
  type Part,
} from './deviceAsks.ts';
import { fromDevice, senderName, shownSender } from './deviceWords.ts';

function player(o: Partial<{ covered: boolean; stuck: 'not_now' | 'title_not_found' | null; paused: boolean; position: number; duration: number; part: Part | null; refuses: boolean; next: boolean; ended: boolean; unread: boolean }> = {}) {
  const pressed: string[] = [];
  let paused = o.paused ?? false;
  let at = o.position ?? 100;
  const controls: AskedControls = {
    covered: () => o.covered ?? false,
    stuck: () => o.stuck ?? null,
    state: () => (paused ? 'paused' : 'playing'),
    ended: () => o.ended ?? false,
    tracksKnown: () => !o.unread,
    position: () => at,
    duration: () => o.duration ?? 600,
    play: async () => {
      pressed.push('play');
      if (o.refuses) return 'refused';
      paused = false;
      return 'started';
    },
    pause: () => {
      pressed.push('pause');
      paused = true;
    },
    seek: (s) => {
      pressed.push(`seek ${s}`);
      at = s;
    },
    part: () => o.part ?? null,
    skip: (p) => pressed.push(`skip ${p}`),
    neighbour: (to, sender) => (o.next === false ? null : () => pressed.push(`open ${to}${sender ? ` for ${sender}` : ''}`)),
    audio: (t) => (t === 'a1' ? (pressed.push('audio a1'), true) : false),
    subtitles: (t) => (t === null || t === 'emb:4' ? (pressed.push(`subtitles ${t}`), true) : false),
    sound: (l, m) => {
      if (o.refuses) return 'refused';
      pressed.push(`sound${l === undefined ? '' : ` ${l}`}${m === undefined ? '' : ` mute ${m}`}`);
      return 'done';
    },
    leave: () => pressed.push('leave'),
    title: () => ({ itemId: 't1', extraId: null }),
    handOver: async () => {
      pressed.push('hand over');
      const state = paused ? ('paused' as const) : ('playing' as const);
      paused = true;
      return { state, positionSec: at + 0.7 };
    },
  };
  return { controls, pressed };
}

const ask = (act: string, more: Partial<Ask> = {}): Ask => ({ id: '1', from: null, until: 0, do: act, ...more });

const answered = async (a: Ask, p = player()) => {
  const obeyed = await obeyAsk(a, p.controls);
  obeyed.after?.();
  return { answer: obeyed.answer, pressed: p.pressed };
};

test('each ask presses its control and answers with the state after it', async () => {
  const cases: [Ask, string[], string, number, Partial<Parameters<typeof player>[0]>?][] = [
    [ask('play'), ['play'], 'playing', 100, { paused: true }],
    [ask('pause'), ['pause'], 'paused', 100],
    [ask('back'), ['seek 90'], 'playing', 90],
    [ask('forward'), ['seek 110'], 'playing', 110],
    [ask('back'), ['seek 0'], 'playing', 0, { position: 4 }],
    [ask('forward'), ['seek 600'], 'playing', 600, { position: 598 }],
    [ask('seek', { positionSec: 1200 }), ['seek 600'], 'playing', 600],
    [ask('seek', { positionSec: 0 }), ['seek 0'], 'playing', 0],
    [ask('skip', { part: 'intro' }), ['skip intro'], 'playing', 100, { part: 'intro' }],
    [ask('audio', { track: 'a1' }), ['audio a1'], 'playing', 100],
    [ask('subtitles', { track: 'emb:4' }), ['subtitles emb:4'], 'playing', 100],
    [ask('subtitles', { track: null }), ['subtitles null'], 'playing', 100],
    [ask('volume', { level: 140 }), ['sound 100'], 'playing', 100],
    [ask('volume', { muted: true }), ['sound mute true'], 'playing', 100],
    // Both at once are one change.
    [ask('volume', { level: -3, muted: false }), ['sound 0 mute false'], 'playing', 100],
  ];
  for (const [a, pressed, state, positionSec, o] of cases) {
    const got = await answered(a, player(o));
    assert.deepEqual(got.pressed, pressed, a.do);
    assert.deepEqual(got.answer, { done: true, state, positionSec }, a.do);
  }
});

test('14.C24: handover gives the title it names up, answers the state from before and leaves', async () => {
  const named = { itemId: 't1', extraId: null };
  assert.deepEqual(await answered(ask('handover', named)), {
    answer: { done: true, state: 'playing', positionSec: 100 },
    pressed: ['hand over', 'leave'],
  });
  assert.deepEqual((await answered(ask('handover', named), player({ paused: true }))).answer, { done: true, state: 'paused', positionSec: 100 });
  // Also under a dialog, which goes with its player.
  assert.deepEqual((await answered(ask('handover', named), player({ covered: true }))).pressed, ['hand over', 'leave']);
});

test('14.C24: handover of another title, or of a player that plays nothing, is not_now and nothing is done', async () => {
  for (const [a, o] of [
    [ask('handover', { itemId: 't2' }), {}],
    [ask('handover', { itemId: 't1', extraId: 'e1' }), {}],
    [ask('handover'), {}],
    [ask('handover', { itemId: 't1' }), { stuck: 'not_now' }],
    [ask('handover', { itemId: 't1' }), { stuck: 'title_not_found' }],
  ] as const) {
    assert.deepEqual(await answered(a, player(o)), { answer: { done: false, reason: 'not_now' }, pressed: [] });
  }
});

test('what cannot be done is answered with why, and nothing is pressed', async () => {
  const cases: [Ask, string, Partial<Parameters<typeof player>[0]>?][] = [
    [ask('pause'), 'not_now', { covered: true }],
    [ask('stop'), 'not_now', { covered: true }],
    [ask('pause'), 'not_now', { stuck: 'not_now' }],
    [ask('play'), 'title_not_found', { stuck: 'title_not_found' }],
    [ask('seek', { positionSec: 4 }), 'not_now', { duration: 0 }],
    [ask('seek'), 'not_now'],
    [ask('skip', { part: 'intro' }), 'not_now', { part: null }],
    [ask('skip', { part: 'intro' }), 'not_now', { part: 'recap' }],
    [ask('next'), 'not_now', { next: false }],
    [ask('audio', { track: 'a9' }), 'cannot_play'],
    [ask('audio'), 'cannot_play'],
    [ask('subtitles', { track: 'nope' }), 'cannot_play'],
    [ask('subtitles'), 'cannot_play'],
    [ask('volume'), 'cannot_play'],
    [ask('volume', { level: 40 }), 'needs_click', { refuses: true }],
    [ask('volume', { muted: false }), 'needs_click', { refuses: true }],
    [ask('start'), 'cannot_play'],
    [ask('rewind'), 'cannot_play'],
  ];
  for (const [a, reason, o] of cases) {
    const got = await answered(a, player(o));
    assert.deepEqual(got.answer, { done: false, reason }, `${a.do} ${reason}`);
    assert.deepEqual(got.pressed, [], `${a.do} ${reason}`);
  }
  const refused = await answered(ask('play'), player({ paused: true, refuses: true }));
  assert.deepEqual(refused.answer, { done: false, reason: 'needs_click' });
});

test('14.C14: a track the player has not: not_now before it knows its tracks, cannot_play after', async () => {
  for (const a of [ask('audio', { track: 'a9' }), ask('subtitles', { track: 'emb:9' })]) {
    assert.deepEqual((await answered(a, player({ unread: true }))).answer, { done: false, reason: 'not_now' }, a.do);
    assert.deepEqual((await answered(a, player())).answer, { done: false, reason: 'cannot_play' }, a.do);
  }
  // One it has is chosen all the same.
  assert.equal((await answered(ask('audio', { track: 'a1' }), player({ unread: true }))).answer.done, true);
});

test('14.C14: play on a title that has ended is not_now', async () => {
  const got = await answered(ask('play'), player({ paused: true, ended: true }));
  assert.deepEqual(got.answer, { done: false, reason: 'not_now' });
  assert.deepEqual(got.pressed, []);
});

test('14.C14: who asked for the episode goes along, and nobody where the ask names none', async () => {
  for (const [from, press] of [
    ["Alex's phone", "open next for Alex's phone"],
    ['   ', 'open next'],
    [null, 'open next'],
  ] as const) {
    assert.deepEqual((await answered(ask('next', { from }))).pressed, [press]);
  }
});

test('next, previous and stop answer first and leave the page after', async () => {
  for (const [act, answer, press] of [
    ['next', { done: true, state: 'loading', positionSec: 0 }, 'open next'],
    ['previous', { done: true, state: 'loading', positionSec: 0 }, 'open previous'],
    ['stop', { done: true, positionSec: 100 }, 'leave'],
  ] as const) {
    const p = player();
    const obeyed = await obeyAsk(ask(act), p.controls);
    assert.deepEqual(obeyed.answer, answer, act);
    assert.deepEqual(p.pressed, [], act);
    obeyed.after!();
    assert.deepEqual(p.pressed, [press], act);
  }
  // stop leaves a player that gave up too.
  const stuck = await obeyAsk(ask('stop'), player({ stuck: 'not_now' }).controls);
  assert.equal(stuck.answer.done, true);
});

test('can is what the player does, volume only where a page sets it', () => {
  assert.deepEqual(canAsk(true), ['play', 'pause', 'seek', 'back', 'forward', 'skip', 'next', 'previous', 'audio', 'subtitles', 'volume', 'stop']);
  assert.ok(!canAsk(false).includes('volume'));
  assert.ok(!canAsk(true).includes('start'));
});

test('14.C24: with device moves every browser gives a title up, and takes one where it can begin with sound', () => {
  assert.ok(!canAsk(true).includes('handover'));
  assert.ok(canAsk(true, { start: false }).includes('handover'));
  assert.ok(!canAsk(true, { start: false }).includes('start'));
  assert.deepEqual(canAsk(false, { start: true }).slice(-2), ['handover', 'start']);
});

test('a rendition is named by the folder of its playlist beside the master', () => {
  const master = '/api/v1/items/x/play/master.m3u8?stream=p';
  const base = 'https://media.example/player/x';
  assert.equal(renditionFolder('https://media.example/api/v1/items/x/play/a0/index.m3u8?stream=p', master, base), 'a0');
  assert.equal(renditionFolder('/api/v1/items/x/play/audio/1/index.m3u8', master, base), 'audio/1');
  assert.equal(renditionFolder('/api/v1/items/x/play/index.m3u8', master, base), undefined);
  assert.equal(renditionFolder('/api/v1/items/y/play/a0/index.m3u8', master, base), undefined);
  assert.equal(renditionFolder(undefined, master, base), undefined);
});

test("a stream of the file's own subtitles goes as emb:4, the web's emb-4", () => {
  assert.equal(subtitleName('emb-4'), 'emb:4');
  assert.equal(subtitleId('emb:4'), 'emb-4');
  assert.equal(subtitleName('3f2a'), '3f2a');
  assert.equal(subtitleId('3f2a'), '3f2a');
});

test('a name the server does not take is left out of the beat, which would be refused whole', () => {
  assert.equal(fittingName('audio/1'), 'audio/1');
  assert.equal(fittingName('a b'), undefined);
  assert.equal(fittingName('a'.repeat(65)), undefined);
  assert.equal(fittingName(''), undefined);
});

const FACTS: BeatFacts = {
  loading: false,
  known: true,
  positionSec: 12.7,
  durationSec: 2483.4,
  rate: 1.25,
  audio: 'a0',
  subtitle: 'emb-4',
  volume: 0.8,
  muted: false,
  part: 'intro',
};

test('the beat says more: position, length, speed, tracks, volume, part', () => {
  assert.deepEqual(fullReport({ state: 'playing', positionSec: 12, height: 1080 }, FACTS), {
    state: 'playing',
    positionSec: 12,
    height: 1080,
    durationSec: 2483,
    rate: 1.25,
    audio: 'a0',
    subtitle: 'emb:4',
    volume: 80,
    muted: false,
    part: 'intro',
  });
  // At the start too; no subtitle is written as null; a name that does not
  // fit is left out.
  const start = fullReport({ state: 'paused' }, { ...FACTS, positionSec: 0, subtitle: null, audio: 'two words', part: null });
  assert.equal(start.positionSec, 0);
  assert.equal(start.subtitle, null);
  assert.ok(!('audio' in start));
  assert.equal(start.part, null);
  const loading = fullReport({ state: 'playing' }, { ...FACTS, loading: true, known: false, durationSec: 0, subtitle: 'a b' });
  assert.equal(loading.state, 'loading');
  assert.ok(!('positionSec' in loading));
  assert.ok(!('durationSec' in loading));
  assert.ok(!('subtitle' in loading));
});

test("14.C14: a sender's name is cut after 32 characters; none reads another device", () => {
  assert.equal(fromDevice(senderName(null)), 'from another device');
  assert.equal(fromDevice(senderName('  ')), 'from another device');
  assert.equal(fromDevice("Alex's phone"), "from Alex's phone");
  assert.equal(shownSender('x'.repeat(32)), 'x'.repeat(32));
  assert.equal(shownSender('x'.repeat(33)), `${'x'.repeat(32)}…`);
});
