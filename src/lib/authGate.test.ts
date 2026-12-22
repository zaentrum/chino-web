// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gateScreen, signInFailed } from './authGate.ts';
import { tabAccount } from './tabAccount.ts';

const base = { leaving: false, isLoading: false, isAuthenticated: true, error: false, accountDeleted: false, start: null };

function tokenFor(sub: string): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'RS256' })}.${b64({ sub })}.signature`;
}

test('once the tab loads anew for another account, the gate shows its splash in place of every screen, whatever else holds', () => {
  for (const isLoading of [false, true]) {
    for (const isAuthenticated of [false, true]) {
      for (const error of [false, true]) {
        for (const accountDeleted of [false, true]) {
          assert.equal(gateScreen({ leaving: true, isLoading, isAuthenticated, error, accountDeleted, start: 'unreachable' }), 'splash');
        }
      }
    }
  }
});

test("the tab's account changing: the screens that showed the first account give way, before the second's token reaches them", () => {
  const tab = tabAccount({ forgetTab: () => undefined, reload: () => undefined });
  const shows = () => gateScreen({ ...base, leaving: tab.leaving() });
  tab.loaded(tokenFor('first'));
  assert.equal(shows(), 'app');
  // The renewal brings the second account's sign-in; the provider re-renders with it.
  tab.loaded(tokenFor('second'));
  assert.equal(shows(), 'splash');
});

test('a renewal nobody answered is not a failed sign-in while signed in or on the way to a page; every other error is', () => {
  const unanswered = { name: 'RenewalUnanswered' };
  assert.equal(signInFailed({ error: unanswered, isLoading: false, isAuthenticated: true }), false);
  assert.equal(signInFailed({ error: unanswered, isLoading: true, isAuthenticated: false }), false);
  // Nobody signed in and nothing on the way: as every error, with sign in again.
  assert.equal(signInFailed({ error: unanswered, isLoading: false, isAuthenticated: false }), true);
  for (const name of ['ErrorResponse', 'TypeError', 'ErrorTimeout', 'Error']) {
    for (const isAuthenticated of [true, false]) {
      assert.equal(signInFailed({ error: { name }, isLoading: false, isAuthenticated }), true, name);
    }
  }
  assert.equal(signInFailed({ isLoading: false, isAuthenticated: true }), false);
});

test('the renewal at the start: the splash while it is made and once refused, its own screen while nobody answers, and no failed sign-in of its refusal', () => {
  const out = { ...base, isAuthenticated: false };
  assert.equal(gateScreen({ ...out, start: 'renewing' }), 'splash');
  assert.equal(gateScreen({ ...out, start: 'refused' }), 'splash');
  assert.equal(gateScreen({ ...out, start: 'unreachable' }), 'unreachable');
  // On the way to the sign-in page, and where that failed.
  assert.equal(gateScreen({ ...out, isLoading: true, start: 'unreachable' }), 'splash');
  assert.equal(gateScreen({ ...out, error: true, start: 'unreachable' }), 'sign-in-failed');
  const refusal = { isLoading: false, isAuthenticated: false, error: { name: 'ErrorResponse', source: 'renewSilent' } };
  assert.equal(signInFailed(refusal, 'refused'), false);
  assert.equal(signInFailed(refusal), true);
  assert.equal(signInFailed({ ...refusal, error: { name: 'TypeError', source: 'signinRedirect' } }, 'refused'), true);
});

test('otherwise, as before: account deleted, the failed sign-in, the splash while signing in, the app', () => {
  assert.equal(gateScreen(base), 'app');
  assert.equal(gateScreen({ ...base, isAuthenticated: false, accountDeleted: true }), 'account-deleted');
  // Still loading: the splash, the mark or not.
  assert.equal(gateScreen({ ...base, isLoading: true, isAuthenticated: false, accountDeleted: true }), 'splash');
  assert.equal(gateScreen({ ...base, isAuthenticated: false, error: true }), 'sign-in-failed');
  assert.equal(gateScreen({ ...base, error: true }), 'sign-in-failed');
  assert.equal(gateScreen({ ...base, isAuthenticated: false }), 'splash');
  assert.equal(gateScreen({ ...base, isLoading: true }), 'splash');
  // Signed in, the mark left over: the app (the gate forgets the mark).
  assert.equal(gateScreen({ ...base, accountDeleted: true }), 'app');
});
