// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  forgetReturn,
  goOnAt,
  keepReturn,
  orderFor,
  playerPath,
  putOrder,
  returnOf,
  StartOrder,
  startWish,
  TAKE_ROOM_MS,
  takeAnswerOf,
  takeOver,
  type StartWish,
  type TakeAnswer,
} from './deviceStart.ts';
import { askOf } from './devices.ts';

const wish = (more: Partial<StartWish> = {}): StartWish => ({
  itemId: 't1',
  extraId: null,
  positionSec: 60,
  audio: null,
  paused: false,
  session: 's-old',
  from: 'Living Room TV',
  ...more,
});

test('14.C24: a start says its title, place, tracks, whether it plays and the session to take over', () => {
  const ask = askOf({ id: '1', do: 'start', from: 'Living Room TV', until: 5, itemId: 't1', extraId: null, positionSec: 62, audio: 'a1', subtitle: null, paused: true, session: 's-old' });
  assert.deepEqual(startWish(ask!), wish({ positionSec: 62, audio: 'a1', subtitle: null, paused: true }));
  // Left out, the subtitle is this device's own choice; no title, no start.
  const bare = startWish(askOf({ id: '2', do: 'start', from: null, until: 5, itemId: 't1' })!);
  assert.deepEqual(bare, wish({ positionSec: null, session: null, from: null }));
  assert.ok(!('subtitle' in bare!));
  assert.equal(startWish(askOf({ id: '3', do: 'start', from: null, until: 5 })!), null);
  assert.equal(playerPath('t 1', null), '/player/t%201');
  assert.equal(playerPath('t1', 'e1'), '/trailer/t1/e1');
});

test('14.C24: a start is given up 4 s before its time is up, unless a take is out or has been answered', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const plain = new StartOrder(wish(), 20_000);
  const sending = new StartOrder(wish(), 20_000);
  const taken = new StartOrder(wish(), 20_000);
  t.mock.timers.tick(20_000 - TAKE_ROOM_MS - 1);
  assert.equal(plain.over, null);
  assert.equal(plain.inTime(), true);
  sending.sending = true;
  taken.took();
  t.mock.timers.tick(1);
  assert.deepEqual(plain.over, { done: false, reason: 'not_now' });
  assert.equal(plain.inTime(), false);
  assert.equal(sending.over, null);
  assert.equal(taken.over, null);
});

test('14.C24: it ends once; a player that goes before its end has been left, one mounted anew at once has not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const order = new StartOrder(wish(), 20_000);
  const first = order.attach();
  first();
  const again = order.attach();
  t.mock.timers.tick(0);
  assert.equal(order.over, null);
  again();
  t.mock.timers.tick(0);
  assert.deepEqual(order.over, { done: false, reason: 'not_now' });
  order.finish({ done: true, state: 'playing', positionSec: 1 });
  assert.deepEqual(await order.result, { done: false, reason: 'not_now' });
});

test('14.C24: only the player of the title asked for carries the order, and only while it is open', () => {
  const order = new StartOrder(wish({ extraId: 'e1' }), Date.now() + 20_000);
  putOrder(order);
  assert.equal(orderFor('t1', 'e1'), order);
  assert.equal(orderFor('t1', null), null);
  assert.equal(orderFor('t2', 'e1'), null);
  order.fail('not_now');
  assert.equal(orderFor('t1', 'e1'), null);
});

test('14.C24: the way back is kept for the title that was left, for a moment', () => {
  const left = { itemId: 't1', extraId: null, positionSec: 30, paused: true, stop: false };
  keepReturn(left, 1_000);
  assert.equal(returnOf('t1', null, 2_000)?.positionSec, 30);
  assert.equal(returnOf('t2', null, 2_000), null);
  assert.equal(returnOf('t1', null, 6_001), null);
  forgetReturn();
  assert.equal(returnOf('t1', null, 2_000), null);
});

test('14.C24: what a take answers: taken, try anew, or refused', () => {
  assert.deepEqual(takeAnswerOf(200, { positionSec: 63, state: 'paused' }), { kind: 'taken', positionSec: 63, paused: true });
  assert.deepEqual(takeAnswerOf(200, { positionSec: null, state: 'playing' }), { kind: 'taken', positionSec: null, paused: false });
  assert.deepEqual(takeAnswerOf(500, null), { kind: 'again' });
  assert.deepEqual(takeAnswerOf(502, null), { kind: 'again' });
  assert.deepEqual(takeAnswerOf(410, { error: 'session_ended', by: 'timeout' }), { kind: 'again' });
  assert.deepEqual(takeAnswerOf(410, { error: 'session_ended', by: 'self' }), { kind: 'refused' });
  assert.deepEqual(takeAnswerOf(503, { error: 'devices_not_now' }), { kind: 'refused' });
  assert.deepEqual(takeAnswerOf(409, { error: 'not_waiting' }), { kind: 'refused' });
  assert.deepEqual(takeAnswerOf(409, { error: 'other_title' }), { kind: 'refused' });
  assert.deepEqual(takeAnswerOf(404, {}), { kind: 'refused' });
});

/** A take stand-in: the answers one after the other, and what was sent. */
function takes(answers: TakeAnswer[], o: { waits?: boolean; opens?: boolean; may?: () => boolean } = {}) {
  const sent: string[] = [];
  let own = 's-new';
  let openings = 0;
  const run = takeOver(
    {
      take: async (old, mine) => {
        sent.push(`${old} ${mine}`);
        return answers.shift()!;
      },
      own: () => own,
      again: async () => {
        openings++;
        own = 's-again';
        return o.opens === false ? null : { id: own, waits: o.waits !== false };
      },
      may: o.may ?? (() => true),
    },
    's-old',
  );
  return { run, sent, openings: () => openings };
}

const TAKEN: TakeAnswer = { kind: 'taken', positionSec: 63, paused: false };

test('14.C24: no answer to the take of the reopened session: that one once more too', async () => {
  const t = takes([{ kind: 'again' }, { kind: 'no_answer' }, TAKEN]);
  assert.deepEqual(await t.run, TAKEN);
  assert.deepEqual(t.sent, ['s-old s-new', 's-old s-again', 's-old s-again']);
});

test('14.C24: no answer to a take: the same once more, never two at a time', async () => {
  const t = takes([{ kind: 'no_answer' }, TAKEN]);
  assert.deepEqual(await t.run, TAKEN);
  assert.deepEqual(t.sent, ['s-old s-new', 's-old s-new']);
  assert.equal(t.openings(), 0);
});

test('14.C24: a 5xx, a waiting session run out or no answer twice: opened once more and taken once, then given up', async () => {
  const once = takes([{ kind: 'again' }, TAKEN]);
  assert.deepEqual(await once.run, TAKEN);
  assert.deepEqual(once.sent, ['s-old s-new', 's-old s-again']);
  const twice = takes([{ kind: 'again' }, { kind: 'again' }, TAKEN]);
  assert.deepEqual(await twice.run, { kind: 'failed' });
  assert.equal(twice.sent.length, 2);
  const silent = takes([{ kind: 'no_answer' }, { kind: 'no_answer' }, TAKEN]);
  assert.deepEqual(await silent.run, TAKEN);
  assert.deepEqual(silent.sent, ['s-old s-new', 's-old s-new', 's-old s-again']);
  assert.equal(silent.openings(), 1);
});

test('14.C24: a refused take is not sent again, and nothing is left to take where the new session waits for none', async () => {
  const refused = takes([{ kind: 'refused' }, TAKEN]);
  assert.deepEqual(await refused.run, { kind: 'failed' });
  assert.equal(refused.sent.length, 1);
  assert.deepEqual(await takes([{ kind: 'again' }, TAKEN], { waits: false }).run, { kind: 'nothing' });
  assert.deepEqual(await takes([{ kind: 'again' }, TAKEN], { opens: false }).run, { kind: 'failed' });
});

test('14.C24: no take begins when its time is up', async () => {
  let asked = 0;
  const t = takes([{ kind: 'again' }, TAKEN], { may: () => ++asked === 1 });
  assert.deepEqual(await t.run, { kind: 'failed' });
  assert.equal(t.sent.length, 1);
  assert.equal(t.openings(), 0);
});

test('14.C24: the title goes on where the take says, else where it stands, never past its end', () => {
  assert.equal(goOnAt(63, 60, 100), 63);
  assert.equal(goOnAt(null, 60, 100), 60);
  assert.equal(goOnAt(250, 60, 100), 99);
  assert.equal(goOnAt(250, 60, 0), 250);
});
