// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIRST_PAUSE_MS, LONGEST_PAUSE_MS, RenewalUnanswered, Retries, signInEnded } from './renewal.ts';

const response = (error: string) => Object.assign(new Error(error), { name: 'ErrorResponse', error });

test('only the OAuth error invalid_grant says the sign-in no longer holds', () => {
  assert.equal(signInEnded(response('invalid_grant')), true);
  for (const code of ['invalid_client', 'unauthorized_client', 'invalid_request', 'slow_down', 'temporarily_unavailable', 'login_required']) {
    assert.equal(signInEnded(response(code)), false, code);
  }
  // What oidc-client-ts throws for an answer that isn't the OAuth error: a
  // page, a status alone, the network, a time limit.
  for (const e of [
    new Error('Invalid response Content-Type: text/html, from URL: https://sign-in.test/token'),
    new Error('Unauthorized (401)'),
    new SyntaxError('Unexpected token'),
    new TypeError('Failed to fetch'),
    Object.assign(new Error('Network timed out'), { name: 'ErrorTimeout' }),
    // The code in words, not as the error's code.
    new Error('invalid_grant'),
    null,
    undefined,
  ]) {
    assert.equal(signInEnded(e), false, String(e));
  }
});

test('a renewal not answered keeps the words of its failure, for details', () => {
  const e = new RenewalUnanswered(new TypeError('Failed to fetch'));
  assert.equal(e.name, 'RenewalUnanswered');
  assert.equal(e.message, 'Failed to fetch');
});

/** Retries under a clock moved by hand: when each try was made, in seconds. */
function clocked(t: { mock: { timers: { enable(o: object): void; tick(ms: number): void } } }) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  const tries: number[] = [];
  let answers = false;
  const retries: Retries = new Retries(() => {
    tries.push(now / 1000);
    if (answers) retries.answered();
    else retries.noAnswer();
  });
  const pass = (ms: number) => {
    for (let i = 0; i < ms / 1000; i++) {
      now += 1000;
      t.mock.timers.tick(1000);
    }
  };
  return { retries, tries, pass, answer: () => (answers = true) };
}

test('a renewal not answered is tried again after pauses that double, from 5 s to 60 s', (t) => {
  assert.equal(FIRST_PAUSE_MS, 5_000);
  assert.equal(LONGEST_PAUSE_MS, 60_000);
  const { retries, tries, pass } = clocked(t);
  retries.noAnswer();
  pass(260_000);
  assert.deepEqual(tries, [5, 15, 35, 75, 135, 195, 255]);
});

test("what else is asked while a try is set up doesn't lengthen the pause", (t) => {
  const { retries, tries, pass } = clocked(t);
  retries.noAnswer();
  pass(3_000);
  retries.noAnswer();
  retries.noAnswer();
  pass(2_000);
  assert.deepEqual(tries, [5]);
});

test('answered: nothing more is tried, and a later failure starts from 5 s', (t) => {
  const { retries, tries, pass, answer } = clocked(t);
  retries.noAnswer();
  pass(5_000);
  answer();
  pass(600_000);
  assert.deepEqual(tries, [5, 15]);
  retries.noAnswer();
  pass(5_000);
  assert.deepEqual(tries, [5, 15, 610]);
});

test('the network back: what waits is tried at once, its pauses anew; nothing waiting, nothing tried', (t) => {
  const { retries, tries, pass } = clocked(t);
  retries.networkBack();
  assert.deepEqual(tries, []);
  retries.noAnswer();
  pass(20_000);
  assert.deepEqual(tries, [5, 15]);
  retries.networkBack();
  pass(5_000);
  assert.deepEqual(tries, [5, 15, 20, 25]);
  retries.answered();
  retries.networkBack();
  pass(600_000);
  assert.deepEqual(tries, [5, 15, 20, 25]);
});
