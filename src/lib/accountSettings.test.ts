// The five playback settings kept with the account (docs/chino, settings
// 16.4.9; 16.C34), lib/accountSettings.ts, against a server and a browser's
// storage held in memory.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLAIM_KEY,
  COPY_PREFIX,
  FIELDS,
  NOTHING_CHOSEN,
  accountSettings,
  choicesBefore,
  settingsAnswer,
  wireLanguage,
  type Choices,
  type Values,
} from './accountSettings.ts';

const token = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`;

/** chino-api's settings, per account, and what was asked of it. */
function server() {
  const kept = new Map<string, Values>();
  const asked: string[] = [];
  const of = (bearer: string) => {
    const sub = JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url').toString()).sub as string;
    if (!kept.has(sub)) kept.set(sub, { ...NOTHING_CHOSEN });
    return { sub, values: kept.get(sub)! };
  };
  const s = {
    kept,
    asked,
    /** Unreachable while true. */
    down: false,
    /** The status a PATCH is answered with instead of 200; 400 refuses the
     *  field sent. */
    refuse: 0,
    /** Answers every GET and PATCH with this instead, when set. */
    other: null as null | { status: number; body: unknown },
    /** Holds the next GET or PATCH until it is let go. */
    hold: null as null | 'get' | 'patch',
    release: (() => {}) as () => void,
    of: (sub: string) => of(token(sub)).values,
    async get(bearer: string) {
      const { sub, values } = of(bearer);
      asked.push(`GET ${sub}`);
      if (s.down) throw new TypeError('failed to fetch');
      const answer = { status: 200, body: structuredClone(values) };
      if (s.hold === 'get') await held();
      return s.other ?? answer;
    },
    async patch(bearer: string, body: Choices) {
      const { sub, values } = of(bearer);
      asked.push(`PATCH ${sub} ${JSON.stringify(body)}`);
      if (s.down) throw new TypeError('failed to fetch');
      if (s.hold === 'patch') await held();
      if (s.other) return s.other;
      if (s.refuse) return { status: s.refuse, body: { error: `${Object.keys(body)[0]}_invalid` } };
      Object.assign(values, body);
      return { status: 200, body: structuredClone(values) };
    },
  };
  function held() {
    s.hold = null;
    return new Promise<void>((resolve) => (s.release = resolve));
  }
  return s;
}

function storage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

/** A tab of a browser: `who` is signed in on it. */
function tab(
  s: ReturnType<typeof server>,
  local: ReturnType<typeof storage>,
  who: string | null,
  { offered = true, device = null as string | null, mayWrite = true } = {},
) {
  const t = {
    bearer: who ? token(who) : null,
    offered,
    /** What the server's flag says when asked again. */
    flag: offered,
    asks: 0,
    device,
    store: accountSettings({
      offered: () => t.offered,
      bearer: () => t.bearer,
      mayWrite: () => mayWrite,
      askFlag: async () => {
        t.asks++;
        t.offered = t.flag;
      },
      get: (b) => s.get(b),
      patch: (b, body) => s.patch(b, body),
      local,
      deviceKept: () => t.device,
      keepOnDevice: (field, value) => t.kept.push([field, value]),
    }),
    /** What the store gave the device to keep. */
    kept: [] as [string, unknown][],
    chosen: () => t.store.view()?.chosen,
  };
  return t;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
const kept = (audio: string, subtitles: string, binge: Record<string, unknown> = {}) =>
  JSON.stringify({
    audio: { preferredLang: audio },
    subtitles: { preferredLang: subtitles },
    binge: { enabled: true, autoSkipIntro: true, autoPlayNext: true, countdownSec: 3, ...binge },
  });

test('a change on one device shows on a second once it reads', async () => {
  const s = server();
  const one = tab(s, storage(), 'anna');
  const two = tab(s, storage(), 'anna');
  await two.store.read();
  assert.equal(two.chosen()!.countdown_seconds, null);
  await one.store.change('countdown_seconds', 5);
  await two.store.read();
  assert.equal(two.chosen()!.countdown_seconds, 5);
});

test('a change sends a PATCH with that field alone, the countdown a whole number', async () => {
  const s = server();
  const t = tab(s, storage(), 'anna');
  await t.store.read();
  s.asked.length = 0;
  await t.store.change('auto_play_next', false);
  await t.store.change('countdown_seconds', 3);
  assert.deepEqual(s.asked, ['PATCH anna {"auto_play_next":false}', 'PATCH anna {"countdown_seconds":3}']);
});

test('languages go in the shortest form, orig as original, off as off; no language is not sent', () => {
  const audio = (v: string) => wireLanguage(v, 'audio_language');
  const subtitles = (v: string) => wireLanguage(v, 'subtitle_language');
  assert.deepEqual(['eng', 'deu', 'ger', 'zh-Hans', 'orig', 'Original'].map(audio), ['en', 'de', 'de', 'zh-Hans', 'original', 'original']);
  assert.deepEqual(['eng', 'off', 'OFF', 'zh-hant'].map(subtitles), ['en', 'off', 'off', 'zh-Hant']);
  assert.deepEqual(['', 'und', 'zxx', 'off'].map(audio), [null, null, null, null]);
  assert.equal(subtitles('orig'), null);
});

test('a first value is never sent: a new account is only read', async () => {
  const s = server();
  const t = tab(s, storage(), 'anna', { device: kept('eng', 'eng') });
  await t.store.read();
  await t.store.read();
  assert.deepEqual(s.asked, ['GET anna', 'GET anna']);
  assert.deepEqual(t.chosen(), NOTHING_CHOSEN);
});

test("a choice made before is only where it differs from the web's old first values", () => {
  assert.deepEqual(choicesBefore(null), {});
  assert.deepEqual(choicesBefore('not json'), {});
  assert.deepEqual(choicesBefore(kept('eng', 'en')), {});
  assert.deepEqual(choicesBefore(kept('orig', 'off', { autoSkipIntro: false, autoPlayNext: false, countdownSec: 30 })), {
    audio_language: 'original',
    subtitle_language: 'off',
    auto_skip_intro: false,
    auto_play_next: false,
    countdown_seconds: 15,
  });
  assert.deepEqual(choicesBefore(kept('deu', 'ger')), { audio_language: 'de', subtitle_language: 'de' });
});

test('a choice made before is sent once, only for fields answered null', async () => {
  const s = server();
  s.of('anna').audio_language = 'fr';
  const local = storage();
  const t = tab(s, local, 'anna', { device: kept('deu', 'off', { countdownSec: 9 }) });
  await t.store.read();
  assert.deepEqual(s.asked, [
    'GET anna',
    'PATCH anna {"subtitle_language":"off"}',
    'PATCH anna {"countdown_seconds":9}',
  ]);
  assert.equal(t.chosen()!.audio_language, 'fr');
  // Cleared on the server since: it is not sent again.
  s.of('anna').subtitle_language = null;
  s.asked.length = 0;
  await t.store.read();
  await tab(s, local, 'anna', { device: kept('deu', 'off') }).store.read();
  assert.deepEqual(s.asked, ['GET anna', 'GET anna']);
});

test('the account signed in first gets the earlier choice; a later one nothing, before or after it is sent', async () => {
  const s = server();
  const local = storage();
  const device = kept('deu', 'eng');
  // Anna is first, and the server is not reached.
  s.down = true;
  await tab(s, local, 'anna', { device }).store.read();
  s.down = false;
  s.asked.length = 0;
  const ben = tab(s, local, 'ben', { device });
  await ben.store.read();
  assert.deepEqual(s.asked, ['GET ben']);
  assert.equal(ben.chosen()!.audio_language, null);
  s.asked.length = 0;
  await tab(s, local, 'anna', { device }).store.read();
  assert.deepEqual(s.asked, ['GET anna', 'PATCH anna {"audio_language":"de"}']);
});

test('signed out before the choice was sent: the next account still gets nothing', async () => {
  const s = server();
  const local = storage();
  const anna = tab(s, local, 'anna', { device: kept('deu', 'eng') });
  s.down = true;
  await anna.store.read();
  s.down = false;
  anna.store.forget('anna');
  s.asked.length = 0;
  const ben = tab(s, local, 'ben', { device: kept('deu', 'eng') });
  await ben.store.read();
  assert.deepEqual(s.asked, ['GET ben']);
});

test('the earlier choice shows before the first answer and is not overwritten by it', async () => {
  const s = server();
  const t = tab(s, storage(), 'anna', { device: kept('eng', 'off') });
  s.hold = 'get';
  const reading = t.store.read();
  await tick();
  assert.equal(t.chosen()!.subtitle_language, 'off');
  s.release();
  await reading;
  assert.equal(t.chosen()!.subtitle_language, 'off');
  assert.equal(s.of('anna').subtitle_language, 'off');
});

test('a change made while the first read is out wins over its answer and over the earlier choice', async () => {
  const s = server();
  const t = tab(s, storage(), 'anna', { device: kept('deu', 'eng') });
  s.hold = 'get';
  const reading = t.store.read();
  await tick();
  const changing = t.store.change('audio_language', 'fr');
  assert.equal(t.chosen()!.audio_language, 'fr');
  s.release();
  await Promise.all([reading, changing]);
  assert.equal(t.chosen()!.audio_language, 'fr');
  assert.equal(s.of('anna').audio_language, 'fr');
  assert.ok(!s.asked.includes('PATCH anna {"audio_language":"de"}'), s.asked.join());
});

test("two accounts never mix, also when one is chosen while the other's request is out", async () => {
  const s = server();
  const local = storage();
  s.of('anna').countdown_seconds = 9;
  const t = tab(s, local, 'anna');
  s.hold = 'get';
  const reading = t.store.read();
  await tick();
  t.bearer = token('ben');
  assert.deepEqual(t.chosen(), NOTHING_CHOSEN);
  s.release();
  await reading;
  assert.deepEqual(t.chosen(), NOTHING_CHOSEN);
  // Anna's change waits; chosen ben, nothing of it goes with ben's bearer.
  t.bearer = token('anna');
  s.down = true;
  await t.store.change('auto_skip_intro', false);
  s.down = false;
  s.asked.length = 0;
  t.bearer = token('ben');
  await t.store.read();
  assert.deepEqual(s.asked, ['GET ben']);
  assert.equal(t.chosen()!.auto_skip_intro, null);
});

test("a change being sent as another account is chosen: the next one waits for its own account's bearer", async () => {
  const s = server();
  const t = tab(s, storage(), 'anna');
  s.hold = 'patch';
  const first = t.store.change('auto_skip_intro', false);
  await tick();
  const second = t.store.change('auto_play_next', false);
  t.bearer = token('ben');
  s.release();
  await Promise.all([first, second]);
  assert.deepEqual(s.asked, ['PATCH anna {"auto_skip_intro":false}']);
  assert.equal(s.of('ben').auto_play_next, null);
});

test('without a connection: the last known values, and a change kept, sent before the next answer is taken up', async () => {
  const s = server();
  const local = storage();
  s.of('anna').countdown_seconds = 7;
  await tab(s, local, 'anna').store.read();
  s.down = true;
  // The app starts anew, offline.
  const t = tab(s, local, 'anna');
  await t.store.read();
  assert.equal(t.chosen()!.countdown_seconds, 7);
  await t.store.change('countdown_seconds', 4);
  await t.store.change('countdown_seconds', 2);
  assert.equal(t.chosen()!.countdown_seconds, 2);
  assert.ok(t.store.waiting());
  s.down = false;
  s.asked.length = 0;
  await t.store.read();
  assert.deepEqual(s.asked, ['PATCH anna {"countdown_seconds":2}', 'GET anna']);
  assert.ok(!t.store.waiting());
});

test('a server error keeps the change waiting; a refusal drops it and the setting goes back', async () => {
  const s = server();
  s.of('anna').countdown_seconds = 7;
  const t = tab(s, storage(), 'anna');
  await t.store.read();
  s.refuse = 503;
  await t.store.change('countdown_seconds', 4);
  assert.ok(t.store.waiting());
  assert.equal(t.chosen()!.countdown_seconds, 4);
  s.refuse = 400;
  await t.store.read();
  assert.ok(!t.store.waiting());
  assert.equal(t.chosen()!.countdown_seconds, 7);
  assert.ok(t.store.view()!.refused.countdown_seconds);
  s.refuse = 0;
  await t.store.change('countdown_seconds', 5);
  assert.equal(t.store.view()!.refused.countdown_seconds, undefined);
});

test("two tabs don't undo each other: an older read in one keeps the other's change", async () => {
  const s = server();
  const local = storage();
  const one = tab(s, local, 'anna');
  const two = tab(s, local, 'anna');
  s.hold = 'get';
  const reading = one.store.read();
  await tick();
  await two.store.change('audio_language', 'de');
  s.release();
  await reading;
  assert.equal(one.chosen()!.audio_language, 'de');
  assert.equal(two.chosen()!.audio_language, 'de');
});

test('two tabs, one field: the later change is the one the server keeps, though the earlier arrives last', async () => {
  const s = server();
  const local = storage();
  const one = tab(s, local, 'anna');
  const two = tab(s, local, 'anna');
  s.hold = 'patch';
  const first = one.store.change('countdown_seconds', 4);
  await tick();
  await two.store.change('countdown_seconds', 9);
  s.release();
  await first;
  assert.equal(s.of('anna').countdown_seconds, 9);
  assert.equal(one.chosen()!.countdown_seconds, 9);
});

test("forgotten at sign-out: the copy and what waits go, in every tab, and a late answer keeps nothing", async () => {
  const s = server();
  const local = storage();
  const one = tab(s, local, 'anna');
  const two = tab(s, local, 'anna');
  s.hold = 'get';
  const reading = two.store.read();
  await tick();
  s.down = true;
  await one.store.change('auto_play_next', false);
  s.down = false;
  one.store.forget('anna');
  two.store.heard(COPY_PREFIX + 'anna', null);
  s.release();
  await reading;
  assert.equal(local.getItem(COPY_PREFIX + 'anna'), null);
  assert.equal(one.chosen(), undefined);
  assert.equal(two.chosen(), undefined);
  assert.ok(!(local.getItem(CLAIM_KEY) ?? '').includes('anna'));
});

test('a server without the flag: no request, no view', async () => {
  const s = server();
  const t = tab(s, storage(), 'anna', { offered: false, device: kept('deu', 'off') });
  await t.store.read();
  await t.store.change('auto_play_next', false);
  assert.deepEqual(s.asked, []);
  assert.equal(t.store.view(), null);
  assert.ok(!t.store.waiting());
});

test('an answer that lacks a field, or has one of another kind, is no answer', () => {
  assert.throws(() => settingsAnswer({}));
  for (const field of FIELDS) assert.throws(() => settingsAnswer({ ...NOTHING_CHOSEN, [field]: undefined }), field);
  assert.throws(() => settingsAnswer({ ...NOTHING_CHOSEN, countdown_seconds: 3.5 }));
});

test('storage off: the tab keeps the values itself', async () => {
  const s = server();
  const off = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
  const t = tab(s, off as unknown as ReturnType<typeof storage>, 'anna');
  await t.store.change('countdown_seconds', 4);
  assert.equal(t.chosen()!.countdown_seconds, 4);
});

test('the earlier choice the server did not take is sent only after a new read: a choice made meanwhile stays', async () => {
  const s = server();
  const local = storage();
  const t = tab(s, local, 'anna', { device: kept('deu', 'eng') });
  s.refuse = 503;
  await t.store.read();
  assert.ok(t.store.waiting(), 'it is tried again');
  assert.equal(t.chosen()!.audio_language, 'de');
  // Another device chooses meanwhile.
  s.of('anna').audio_language = 'fr';
  s.refuse = 0;
  s.asked.length = 0;
  await t.store.read();
  assert.deepEqual(s.asked, ['GET anna']);
  assert.equal(s.of('anna').audio_language, 'fr');
  assert.equal(t.chosen()!.audio_language, 'fr');
  assert.ok(!t.store.waiting());
});

test('the earlier choice still never chosen at the next read is sent then, after the read', async () => {
  const s = server();
  const t = tab(s, storage(), 'anna', { device: kept('deu', 'off') });
  s.refuse = 503;
  await t.store.read();
  assert.deepEqual(s.asked, ['GET anna', 'PATCH anna {"audio_language":"de"}']);
  s.refuse = 0;
  s.asked.length = 0;
  await t.store.read();
  assert.deepEqual(s.asked, ['GET anna', 'PATCH anna {"audio_language":"de"}', 'PATCH anna {"subtitle_language":"off"}']);
});

test('a refused earlier choice is dropped without a word; a field the person changed is not sent for it', async () => {
  const s = server();
  const local = storage();
  const t = tab(s, local, 'anna', { device: kept('deu', 'off') });
  s.refuse = 400;
  await t.store.read();
  assert.deepEqual(t.store.view()!.refused, {});
  s.refuse = 0;
  s.asked.length = 0;
  await t.store.read();
  assert.deepEqual(s.asked, ['GET anna']);

  const other = server();
  const u = tab(other, storage(), 'anna', { device: kept('deu', 'off') });
  other.down = true;
  await u.store.read();
  await u.store.change('audio_language', 'fr');
  other.down = false;
  // The person's change is refused: theirs still, so the earlier one is not sent.
  other.refuse = 400;
  await u.store.read();
  other.refuse = 0;
  await u.store.read();
  assert.ok(!other.asked.includes('PATCH anna {"audio_language":"de"}'), other.asked.join());
  assert.equal(other.of('anna').audio_language, null);
});

test('any answer but a refusal of the field is a server that keeps nothing now: all is kept, the flag asked', async () => {
  for (const answer of [
    { status: 400, body: { error: 'setting_unknown' } },
    { status: 400, body: null },
    { status: 404, body: null },
    { status: 503, body: null },
    { status: 200, body: { language: null } },
  ]) {
    const why = JSON.stringify(answer);
    const s = server();
    s.of('anna').countdown_seconds = 7;
    const local = storage();
    const t = tab(s, local, 'anna', { device: kept('deu', 'eng') });
    s.down = true;
    await t.store.read(); // the claim, and nothing read
    s.down = false;
    await t.store.read();
    s.other = answer;
    await t.store.change('countdown_seconds', 4);
    assert.equal(t.asks, 1, why);
    assert.ok(t.store.waiting(), why);
    assert.equal(t.chosen()!.countdown_seconds, 4, why);
    assert.deepEqual(t.store.view()!.refused, {}, why);
    await t.store.read();
    assert.equal(JSON.parse(local.getItem(COPY_PREFIX + 'anna')!).known.audio_language, 'de', why);
    assert.ok(t.asks > 1, why);
  }
});

test('#98: what waits goes to the device only as the flag goes, and not for an account that left meanwhile', async () => {
  for (const leaves of [false, true]) {
    const s = server();
    const t = tab(s, storage(), 'anna');
    await t.store.read();
    // Not kept now, but the server still says it keeps them.
    s.other = { status: 503, body: null };
    await t.store.change('countdown_seconds', 4);
    assert.deepEqual(t.kept, []);
    s.other = { status: 404, body: null };
    t.flag = false;
    s.hold = 'patch';
    const out = t.store.change('auto_play_next', false);
    await tick();
    if (leaves) t.store.forget('anna');
    s.release();
    await out;
    assert.deepEqual(t.kept, leaves ? [] : [['auto_play_next', false], ['countdown_seconds', 4]], `left ${leaves}`);
  }
});

test('#109: set back while the app is closed, what waits goes to the device once, and a later choice there stays', async () => {
  const s = server();
  const local = storage();
  const first = tab(s, local, 'anna');
  await first.store.read();
  s.down = true;
  await first.store.change('countdown_seconds', 4);
  s.down = false;
  // Loaded anew, set back already.
  const later = tab(s, local, 'anna', { offered: false });
  await later.store.read();
  assert.deepEqual(later.kept, [['countdown_seconds', 4]]);
  // Whoever chooses on the device meanwhile is not undone by the next read,
  // nor by the next start.
  await later.store.read();
  assert.deepEqual(later.kept, [['countdown_seconds', 4]]);
  const again = tab(s, local, 'anna', { offered: false });
  await again.store.read();
  assert.deepEqual(again.kept, []);
  assert.ok(again.store.waiting(), 'still to be sent');
});

test('#109: a press on the device while set back is not written there again over a later choice', async () => {
  const s = server();
  const local = storage();
  const first = tab(s, local, 'anna');
  await first.store.read();
  s.down = true;
  await first.store.change('countdown_seconds', 4);
  s.down = false;
  const later = tab(s, local, 'anna', { offered: false });
  assert.equal(later.store.change('countdown_seconds', 9), null);
  // Whoever chooses on the device after that press stays at the next start.
  const again = tab(s, local, 'anna', { offered: false });
  await again.store.read();
  assert.deepEqual(again.kept, []);
});

test('rolled back, the earlier choice waits and the account is not done; updated while the app runs, it is sent', async () => {
  const s = server();
  const local = storage();
  const t = tab(s, local, 'anna', { device: kept('deu', 'eng') });
  s.other = { status: 400, body: { error: 'setting_unknown' } };
  t.flag = false;
  await t.store.read();
  assert.equal(t.store.view(), null, 'the flag was asked: the settings are the device\'s');
  assert.ok(!JSON.parse(local.getItem(CLAIM_KEY)!).done);
  s.other = null;
  s.asked.length = 0;
  t.flag = true;
  await t.store.read();
  assert.deepEqual(s.asked, ['GET anna', 'PATCH anna {"audio_language":"de"}']);
});

test('a change made while rolled back takes the place of the one still waiting', async () => {
  const s = server();
  const t = tab(s, storage(), 'anna');
  await t.store.read();
  s.down = true;
  await t.store.change('countdown_seconds', 4);
  s.down = false;
  t.offered = t.flag = false;
  assert.equal(t.store.change('countdown_seconds', 9), null);
  assert.equal(t.store.change('auto_play_next', false), null);
  t.flag = true;
  s.asked.length = 0;
  await t.store.read();
  assert.deepEqual(s.asked, ['PATCH anna {"countdown_seconds":9}', 'GET anna']);
});

test('a sign-out while the server keeps nothing uses up nothing of the earlier choice', async () => {
  const device = kept('deu', 'eng');
  for (const claimed of [false, true]) {
    const s = server();
    const local = storage();
    const anna = tab(s, local, 'anna', { device });
    if (claimed) {
      // Claimed before the server was rolled back.
      s.down = true;
      await anna.store.read();
      s.down = false;
    }
    anna.offered = anna.flag = false;
    await anna.store.read();
    anna.store.forget('anna');
    s.asked.length = 0;
    await tab(s, local, 'ben', { device }).store.read();
    assert.deepEqual(s.asked, ['GET ben', 'PATCH ben {"audio_language":"de"}'], `claimed ${claimed}`);
  }
});

/** Anna's countdown of 4 seconds waits, her earlier choice not finished, and
 *  the server is set back: the device keeps her change beside its older
 *  choice of German audio. */
async function annaSetBack(s: ReturnType<typeof server>, local: ReturnType<typeof storage>, failing: 'read' | 'send') {
  const anna = tab(s, local, 'anna', { device: kept('deu', 'eng') });
  // Not reached at all, or the read answers and no PATCH is taken.
  if (failing === 'read') s.down = true;
  else s.refuse = 503;
  await anna.store.read();
  await anna.store.change('countdown_seconds', 4);
  s.down = false;
  s.refuse = 0;
  s.other = { status: 404, body: null };
  anna.flag = false;
  await anna.store.read();
  assert.deepEqual(anna.kept, [['countdown_seconds', 4]]);
  s.other = null;
  s.asked.length = 0;
  return anna;
}
const afterAnna = kept('deu', 'eng', { countdownSec: 4 });

test("#110: a waiting change kept on the device is not the next account's earlier choice after a sign-out", async () => {
  for (const failing of ['read', 'send'] as const) {
    const s = server();
    const local = storage();
    const anna = await annaSetBack(s, local, failing);
    anna.store.forget('anna');
    assert.ok(!(local.getItem(CLAIM_KEY) ?? '').includes('anna'), failing);
    const ben = tab(s, local, 'ben', { device: afterAnna });
    await ben.store.read();
    assert.deepEqual(s.asked, ['GET ben', 'PATCH ben {"audio_language":"de"}'], failing);
    assert.equal(s.of('ben').countdown_seconds, null, failing);
    assert.equal(ben.chosen()!.countdown_seconds, null, failing);
  }
});

test("#110: another account's waiting change is not sent as the claiming account's earlier choice", async () => {
  for (const leaves of [false, true]) {
    const s = server();
    const local = storage();
    const device = kept('deu', 'eng');
    const anna = tab(s, local, 'anna', { device });
    s.down = true;
    await anna.store.read();
    const ben = tab(s, local, 'ben', { device });
    await ben.store.change('countdown_seconds', 4);
    s.down = false;
    s.other = { status: 404, body: null };
    ben.flag = false;
    await ben.store.read();
    if (leaves) ben.store.forget('ben');
    s.other = null;
    s.asked.length = 0;
    await tab(s, local, 'anna', { device: afterAnna }).store.read();
    assert.deepEqual(s.asked, ['GET anna', 'PATCH anna {"audio_language":"de"}'], `left ${leaves}`);
  }
});

test('#110: a change that took the waiting one\'s place while set back goes with its account too', async () => {
  const s = server();
  const local = storage();
  const anna = await annaSetBack(s, local, 'read');
  assert.equal(anna.store.change('countdown_seconds', 9), null);
  anna.store.forget('anna');
  await tab(s, local, 'ben', { device: kept('deu', 'eng', { countdownSec: 9 }) }).store.read();
  assert.deepEqual(s.asked, ['GET ben', 'PATCH ben {"audio_language":"de"}']);
});

test('#110: a press that takes the waiting one\'s place after a reload on the set-back server goes with its account', async () => {
  const s = server();
  const local = storage();
  const device = kept('deu', 'eng');
  const offline = tab(s, local, 'anna', { device });
  s.down = true;
  await offline.store.read();
  await offline.store.change('countdown_seconds', 4);
  s.down = false;
  // Loaded anew, set back already: nothing of the change is on the device yet.
  const anna = tab(s, local, 'anna', { offered: false, device });
  assert.equal(anna.store.change('countdown_seconds', 9), null);
  anna.store.forget('anna');
  s.asked.length = 0;
  await tab(s, local, 'ben', { device: kept('deu', 'eng', { countdownSec: 9 }) }).store.read();
  assert.deepEqual(s.asked, ['GET ben', 'PATCH ben {"audio_language":"de"}']);
});

test('#110: a press after the account left in another tab is a choice of the device again', async () => {
  const s = server();
  const local = storage();
  const anna = await annaSetBack(s, local, 'read');
  const other = tab(s, local, 'anna', { offered: false, device: afterAnna });
  anna.store.forget('anna');
  other.store.heard(COPY_PREFIX + 'anna', null);
  assert.equal(other.store.change('countdown_seconds', 7), null);
  await tab(s, local, 'ben', { device: kept('deu', 'eng', { countdownSec: 7 }) }).store.read();
  assert.deepEqual(s.asked, ['GET ben', 'PATCH ben {"audio_language":"de"}', 'PATCH ben {"countdown_seconds":7}']);
});

test('#110: a setting made anew on the server that keeps none is a choice of the device again', async () => {
  const s = server();
  const local = storage();
  (await annaSetBack(s, local, 'read')).store.forget('anna');
  const device = kept('deu', 'eng', { countdownSec: 7 });
  const ben = tab(s, local, 'ben', { offered: false, device });
  assert.equal(ben.store.change('countdown_seconds', 7), null);
  ben.offered = true;
  await ben.store.read();
  assert.deepEqual(s.asked, ['GET ben', 'PATCH ben {"audio_language":"de"}', 'PATCH ben {"countdown_seconds":7}']);
});

test("a deleted account's claim ends, whatever the server; another account's stays", async () => {
  const device = kept('deu', 'eng');
  const s = server();
  const local = storage();
  const anna = tab(s, local, 'anna', { device });
  s.down = true;
  await anna.store.read();
  s.down = false;
  anna.store.forget('ben', true);
  assert.equal(JSON.parse(local.getItem(CLAIM_KEY)!).to, 'anna');
  anna.offered = false;
  anna.store.forget('anna', true);
  s.asked.length = 0;
  await tab(s, local, 'ben', { device }).store.read();
  assert.deepEqual(s.asked, ['GET ben']);
});

test("an answer out as the account leaves is not kept in the copy made when it is back", async () => {
  for (const hold of ['get', 'patch'] as const) {
    const s = server();
    const local = storage();
    s.of('anna').countdown_seconds = 7;
    const one = tab(s, local, 'anna');
    const two = tab(s, local, 'anna');
    s.hold = hold;
    const out = hold === 'get' ? one.store.read() : one.store.change('countdown_seconds', 4);
    await tick();
    one.store.forget('anna');
    two.store.heard(COPY_PREFIX + 'anna', null);
    // Signed in again, in a tab loaded anew: a copy made anew.
    const again = tab(s, local, 'anna');
    s.down = true;
    await again.store.read();
    await again.store.change('countdown_seconds', 9);
    s.down = false;
    s.release();
    await out;
    const copy = JSON.parse(local.getItem(COPY_PREFIX + 'anna')!);
    assert.deepEqual([copy.known, copy.waiting], [{}, { countdown_seconds: 9 }], hold);
  }
});

test("a tab loaded for another account asks nothing, takes no change and claims nothing", async () => {
  const s = server();
  const local = storage();
  const t = tab(s, local, 'anna', { device: kept('deu', 'eng'), mayWrite: false });
  await t.store.read();
  assert.equal(t.store.change('countdown_seconds', 4), null);
  assert.deepEqual(s.asked, []);
  assert.equal(local.getItem(CLAIM_KEY), null);
});

test('one request at a time for an account', async () => {
  const s = server();
  const t = tab(s, storage(), 'anna');
  s.hold = 'patch';
  const first = t.store.change('countdown_seconds', 4);
  await tick();
  const second = t.store.change('auto_play_next', false);
  const reading = t.store.read();
  await tick();
  assert.deepEqual(s.asked, ['PATCH anna {"countdown_seconds":4}']);
  s.release();
  await Promise.all([first, second, reading]);
  assert.deepEqual(s.asked.slice(1), ['PATCH anna {"auto_play_next":false}', 'GET anna']);
});

test('no account takes the earlier choice while the server keeps none', async () => {
  const s = server();
  const local = storage();
  const device = kept('deu', 'eng');
  // Anna, on the older server, never signs out: the sign-in ran out.
  await tab(s, local, 'anna', { offered: false, device }).store.read();
  await tab(s, local, 'ben', { device }).store.read();
  assert.deepEqual(s.asked, ['GET ben', 'PATCH ben {"audio_language":"de"}']);
});
