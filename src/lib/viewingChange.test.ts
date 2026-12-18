// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// A viewing in Watch history can be moved to another day or deleted (docs/chino, 16.C31).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROW_IDLE, changeViewingDay, deleteViewing, rowAfter } from './viewingChange.ts';

type Sent = { url: string; init: { method: string; headers: Record<string, string>; body?: string } };

function server(status: number, body: unknown = null) {
  const sent: Sent[] = [];
  const send = async (url: string, init: Sent['init']) => {
    sent.push({ url, init });
    return { status, json: async () => body };
  };
  return { sent, send };
}

test('16C31: a change of day is a PATCH of the viewing with the day and the viewer\'s zone', async () => {
  const s = server(204);
  assert.equal(await changeViewingDay(s.send, 't', 42, '2026-12-01', 'America/New_York'), 'done');
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].url, '/api/v1/me/viewings/42?tz=America%2FNew_York');
  assert.equal(s.sent[0].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(s.sent[0].init.body ?? ''), { watched_on: '2026-12-01' });
  assert.equal(s.sent[0].init.headers.Authorization, 'Bearer t');
});

test('16C31: a delete is a DELETE of the viewing with its id and no body', async () => {
  const s = server(204);
  assert.equal(await deleteViewing(s.send, 't', 7), 'done');
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].url, '/api/v1/me/viewings/7');
  assert.equal(s.sent[0].init.method, 'DELETE');
  assert.equal(s.sent[0].init.body, undefined);
});

test('16C31: a later day is refused under the day, and the row is not touched', async () => {
  const s = server(400, { error: 'watched_on_in_future' });
  assert.equal(await changeViewingDay(s.send, 't', 1, '2099-01-01', 'Z'), 'future');
});

test('16C31: done reloads the history and the row is idle', async () => {
  assert.deepEqual(rowAfter('change', 'done'), { row: ROW_IDLE, reload: true });
  assert.deepEqual(rowAfter('delete', 'done'), { row: ROW_IDLE, reload: true });
});

test('16C31: a viewing already gone (404) is no failure: the history reloads', async () => {
  const s = server(404);
  const outcome = await deleteViewing(s.send, 't', 9);
  assert.equal(outcome, 'gone');
  assert.deepEqual(rowAfter('delete', outcome), { row: ROW_IDLE, reload: true });
});

test('16C31: a failure keeps the row as it was and says what failed', async () => {
  for (const [status, body] of [[500, null], [400, { error: 'watched_on_invalid' }], [400, null]] as const) {
    const outcome = await changeViewingDay(server(status, body).send, 't', 1, '2026-12-01', 'Z');
    assert.equal(outcome, 'failed');
    assert.deepEqual(rowAfter('change', outcome), { row: { busy: false, failure: "Couldn't change the day." }, reload: false });
  }
  const refused = async () => {
    throw new Error('offline');
  };
  const outcome = await deleteViewing(refused, 't', 1);
  assert.deepEqual(rowAfter('delete', outcome), { row: { busy: false, failure: "Couldn't delete the viewing." }, reload: false });
});
