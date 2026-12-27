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
    /** The status a PATCH is answered with instead of 200. */
    refuse: 0,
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
      return answer;
    },
    async patch(bearer: string, body: Choices) {
      const { sub, values } = of(bearer);
      asked.push(`PATCH ${sub} ${JSON.stringify(body)}`);
      if (s.down) throw new TypeError('failed to fetch');
      if (s.hold === 'patch') await held();
      if (s.refuse) return { status: s.refuse, body: null };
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
  { offered = true, device = null as string | null } = {},
) {
  const t = {
    bearer: who ? token(who) : null,
    offered,
    device,
    store: accountSettings({
      offered: () => t.offered,
      bearer: () => t.bearer,
      mayWrite: () => true,
      get: (b) => s.get(b),
      patch: (b, body) => s.patch(b, body),
      local,
      deviceKept: () => t.device,
    }),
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
  // The first run is against a server that keeps nothing: anna takes the claim.
  await tab(s, local, 'anna', { offered: false, device }).store.read();
  assert.deepEqual(s.asked, []);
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
  const anna = tab(s, local, 'anna', { offered: false, device: kept('deu', 'eng') });
  await anna.store.read();
  anna.store.forget('anna');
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
