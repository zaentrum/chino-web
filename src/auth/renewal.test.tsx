// What a renewal of the sign-in comes to, with the app's own sign-in: the
// installed oidc-client-ts and react-oidc-context, the gate and a screen
// that couldn't load, against a stand-in for the sign-in service. The clock
// is moved by hand.

import { act, cleanup, render, screen } from '@testing-library/react';
import { InMemoryWebStorage, Version, type UserManager } from 'oidc-client-ts';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from 'react-oidc-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The gate's other parts, which ask the server for things of their own.
vi.mock('../hooks/useCatalogEvents', () => ({ useCatalogEvents: () => undefined }));
vi.mock('../hooks/useContributions', () => ({
  useContributionsReading: () => undefined,
  forgetContributions: () => undefined,
}));

const ISSUER = 'https://sign-in.test/realm';
const KEY = `oidc.user:${ISSUER}:chino`;

/** An access token that names its account, as far as the app reads one. */
const token = (n: number, sub = 'anna') => `header.${btoa(JSON.stringify({ sub, n }))}.signature`;

// The sign-in service's answers to a renewal.

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const page = (status: number) => () =>
  new Response('<html>not the sign-in service</html>', { status, headers: { 'Content-Type': 'text/html' } });
const bare = (status: number) => () => new Response('', { status });

const NOT_ANSWERED: Array<[string, () => Response]> = [
  ['429', json(429, { error: 'slow_down' })],
  ['429 with a page', page(429)],
  ['500', bare(500)],
  ['503 with a page', page(503)],
  ['a page in the answer’s place', page(200)],
  ['a bare 401', bare(401)],
  ['401 invalid_client', json(401, { error: 'invalid_client' })],
  ['401 unauthorized_client', json(401, { error: 'unauthorized_client' })],
  ['400 invalid_request', json(400, { error: 'invalid_request' })],
  ['200 without a token', json(200, {})],
  ['200 that says invalid_grant', json(200, { error: 'invalid_grant' })],
  [
    'no network',
    () => {
      throw new TypeError('Failed to fetch');
    },
  ],
];

const renewed = json(200, { access_token: token(2), refresh_token: 'refresh-2', token_type: 'Bearer', expires_in: 3600 });
const refused = json(400, { error: 'invalid_grant', error_description: 'Token is not active' });

/** The app's runtime config, as far as the sign-in reads it. */
const CONFIG = {
  apiBase: '',
  oidcEnabled: true,
  oidcIssuer: ISSUER,
  oidcAudience: '',
  oidcClientId: { web: 'chino' },
  features: { feedback: false, watchlistKinds: false, homeRows: false, extensions: false },
};

/** What the service answers next; 'silence' not until `answerLate`. */
let answer: (() => Response | Promise<Response>) | 'silence';
let answerLate: (what: () => Response) => void;
/** When each renewal was sent, in ms of the test's clock. */
let sent: number[];
/** What may cut each one off; undefined where nothing does. */
let signals: Array<AbortSignal | undefined>;
/** Where the page was sent: the sign-in or the sign-out. */
let went: string[];
/** The test's managers: stopped after it, so none tries again in the next. */
const opened: UserManager[] = [];

function service() {
  // As a browser's fetch: an aborted request fails, answered or not.
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/.well-known/openid-configuration')) {
      return json(200, {
        issuer: ISSUER,
        token_endpoint: `${ISSUER}/token`,
        authorization_endpoint: `${ISSUER}/auth`,
        end_session_endpoint: `${ISSUER}/logout`,
      })();
    }
    if (url === `${ISSUER}/token`) {
      sent.push(Date.now());
      const signal = init?.signal ?? undefined;
      signals.push(signal);
      return new Promise<Response>((resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        if (answer === 'silence') answerLate = (what) => resolve(what());
        else Promise.resolve().then(answer).then(resolve, reject);
      });
    }
    return new Response('', { status: 404 });
  });
}

const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');

async function pass(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/**
 * The app, signed in with an access token that has `expiresIn` seconds left:
 * the library renews it by itself 60 s before it runs out. `show` puts a
 * screen into the app.
 */
async function open(expiresIn: number) {
  localStorage.setItem(
    KEY,
    JSON.stringify({
      access_token: token(1),
      refresh_token: 'refresh-1',
      token_type: 'Bearer',
      scope: 'openid profile email',
      profile: { sub: 'anna' },
      expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    }),
  );
  vi.resetModules();
  const { buildOidcConfig } = await import('./oidc');
  const { AuthGate } = await import('./AuthGate');
  const { CouldntLoad } = await import('../components/CouldntLoad');
  const config = buildOidcConfig(CONFIG);
  const manager = config.userManager!;
  opened.push(manager);
  // The page doesn't really leave: what it would have gone to is noted.
  (manager as unknown as { _redirectNavigator: unknown })._redirectNavigator = {
    prepare: async () => ({
      navigate: (to: { url: string }) => {
        went.push(to.url);
        return new Promise<never>(() => {});
      },
      close: () => undefined,
    }),
  };
  const tree = (inApp?: ReactNode) => (
    <AuthProvider {...config}>
      <AuthGate>
        <p>the app</p>
        {inApp}
      </AuthGate>
    </AuthProvider>
  );
  const { rerender } = render(tree());
  await pass();
  return { manager, CouldntLoad, show: (inApp: ReactNode) => act(async () => rerender(tree(inApp))) };
}

const signInFailed = () => screen.queryByText("couldn't sign you in");
const app = () => screen.queryByText('the app');

/** Past the automatic renewal of a sign-in opened with 90 s, sent at 30 s,
 *  and before its first retry. */
const toFirstRenewal = () => pass(32_000);

/** Signs out as the app's menu does: through the context. */
function SignOut() {
  const auth = useAuth();
  return <button onClick={() => void auth.signoutRedirect()}>sign out</button>;
}

beforeEach(() => {
  vi.useFakeTimers();
  // The browser's storage, anew for each test: a newer Node has a
  // localStorage of its own that hides jsdom's and holds nothing.
  vi.stubGlobal('localStorage', new InMemoryWebStorage());
  vi.stubGlobal('sessionStorage', new InMemoryWebStorage());
  sent = [];
  signals = [];
  went = [];
  answer = renewed;
  service();
});

afterEach(async () => {
  cleanup();
  opened.splice(0).forEach((manager) => manager.stopSilentRenew());
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('an automatic renewal that gets no answer', () => {
  it.each(NOT_ANSWERED)('%s: the sign-in stays and the app stays on screen', async (_, what) => {
    answer = what;
    await open(90);
    await toFirstRenewal();
    expect(sent.length).toBe(1);
    expect(signInFailed()).toBeNull();
    expect(app()).not.toBeNull();
    expect(stored()).toMatchObject({ access_token: token(1), refresh_token: 'refresh-1' });
    expect(went).toEqual([]);
  });

  it('no answer at all: the same, and the refresh token is not sent again while it is waited for', async () => {
    answer = 'silence';
    await open(90);
    await toFirstRenewal();
    await pass(170_000);
    expect(sent.length).toBe(1);
    expect(signInFailed()).toBeNull();
    expect(app()).not.toBeNull();
    expect(stored()).toMatchObject({ refresh_token: 'refresh-1' });
  });

  it('an answer that comes after 30 s is still kept', async () => {
    answer = 'silence';
    await open(90);
    await toFirstRenewal();
    await pass(45_000);
    await act(async () => answerLate(renewed));
    await vi.waitFor(() => expect(stored()).toMatchObject({ access_token: token(2), refresh_token: 'refresh-2' }));
    await pass(600_000);
    expect(sent.length).toBe(1);
    expect(app()).not.toBeNull();
  });

  it('a refusal that comes after 30 s ends it all the same', async () => {
    answer = 'silence';
    await open(90);
    await toFirstRenewal();
    await pass(45_000);
    expect(signInFailed()).toBeNull();
    await act(async () => answerLate(refused));
    await pass(3_000);
    expect(signInFailed()).not.toBeNull();
    await pass(600_000);
    expect(sent.length).toBe(1);
  });

  it('an answer that comes late and says nothing is tried again', async () => {
    answer = 'silence';
    await open(90);
    await toFirstRenewal();
    await pass(45_000);
    answer = page(503);
    await act(async () => answerLate(page(503)));
    await pass(60_000);
    expect(sent.length).toBeGreaterThan(1);
    expect(signInFailed()).toBeNull();
  });

  it('is tried again after 5 s, doubling to 60 s', async () => {
    answer = page(503);
    await open(90);
    await pass(36_000);
    await pass(400_000);
    const pauses = sent.slice(1).map((at, i) => Math.round((at - sent[i]) / 1000));
    expect(pauses.slice(0, 7)).toEqual([5, 10, 20, 40, 60, 60, 60]);
    expect(signInFailed()).toBeNull();
  });

  it('is tried at once when the network returns, and the pauses start anew', async () => {
    answer = page(503);
    await open(90);
    await pass(36_000);
    await pass(36_000);
    const before = sent.length;
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await pass();
    expect(sent.length).toBe(before + 1);
    await pass(5_000);
    expect(sent.length).toBe(before + 2);
  });

  it('once answered, the new sign-in is kept and nothing more is tried', async () => {
    answer = page(503);
    await open(90);
    await toFirstRenewal();
    answer = renewed;
    await pass(5_000);
    expect(stored()).toMatchObject({ access_token: token(2), refresh_token: 'refresh-2' });
    const tries = sent.length;
    await pass(600_000);
    expect(sent.length).toBe(tries);
    expect(app()).not.toBeNull();
  });

  it('a later try that is refused ends it: sign-in failed, and nothing more is tried', async () => {
    answer = page(503);
    await open(90);
    await toFirstRenewal();
    answer = refused;
    await pass(8_000);
    expect(signInFailed()).not.toBeNull();
    const tries = sent.length;
    await pass(600_000);
    expect(sent.length).toBe(tries);
  });

  // The library's automatic renewal ended with no error raised: whoever finds
  // the refusal has to tell it.
  it('waiting for an answer, the tab is seen again and that renewal is refused: sign-in failed', async () => {
    answer = page(503);
    await open(90);
    await toFirstRenewal();
    answer = refused;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await pass(3_000);
    expect(signInFailed()).not.toBeNull();
    const tries = sent.length;
    await pass(600_000);
    expect(sent.length).toBe(tries);
  });

  it('waiting for an answer, a screen’s renewal is refused: to sign-in, once, as without the wait', async () => {
    answer = page(503);
    const { CouldntLoad, show } = await open(90);
    await toFirstRenewal();
    answer = refused;
    const { HttpError } = await import('../lib/loadFailure');
    await show(<CouldntLoad title="couldn't load the movies" error={new HttpError(401)} onRetry={() => undefined} />);
    await pass(3_000);
    expect(went.length).toBe(1);
    expect(went[0].startsWith(`${ISSUER}/auth`)).toBe(true);
    await pass(600_000);
    expect(went.length).toBe(1);
  });

  it('stops being tried once the sign-in is removed: no token sent, no frame to the sign-in page', async () => {
    answer = page(503);
    const { manager } = await open(90);
    const frame = vi.fn(async () => {
      throw new Error('no frame here');
    });
    (manager as unknown as { _iframeNavigator: unknown })._iframeNavigator = { prepare: frame };
    await pass(36_000);
    await act(() => manager.removeUser());
    const tries = sent.length;
    await pass(600_000);
    expect(sent.length).toBe(tries);
    expect(frame).not.toHaveBeenCalled();
  });

  it('stops being tried when the renewals are stopped (a deleted account)', async () => {
    answer = page(503);
    const { manager } = await open(90);
    await pass(36_000);
    act(() => manager.stopSilentRenew());
    const tries = sent.length;
    await pass(600_000);
    expect(sent.length).toBe(tries);
  });

  it('the person can still sign out, and so sign in again, while the service stays strange', async () => {
    answer = page(503);
    const { show } = await open(90);
    await show(<SignOut />);
    await toFirstRenewal();
    await pass(300_000);
    await act(async () => screen.getByText('sign out').click());
    await vi.waitFor(() => expect(went.some((url) => url.startsWith(`${ISSUER}/logout`))).toBe(true));
    await pass();
    expect(stored()).toBeNull();
    expect(signInFailed()).toBeNull();
    const tries = sent.length;
    await pass(600_000);
    expect(sent.length).toBe(tries);
  });
});

describe('a renewal that never ends', () => {
  /** The headers come, the body never does. */
  const unending = () =>
    new Response(new ReadableStream({ start() {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  it.each([
    ['no answer at all', 'silence' as const],
    ['headers and no end', unending],
  ])('%s: given up after 3 min, and a new one is sent', async (_, what) => {
    answer = what;
    await open(90);
    await toFirstRenewal();
    await pass(170_000);
    expect(sent.length).toBe(1);
    answer = renewed;
    await pass(60_000);
    expect(sent.length).toBe(2);
    expect(stored()).toMatchObject({ access_token: token(2), refresh_token: 'refresh-2' });
    expect(signInFailed()).toBeNull();
    expect(app()).not.toBeNull();
  });

  // The renewal went out at 30 s: given up at 210 s, and tried by itself
  // again only 10 s later.
  it.each([
    ['a screen’s "try again"', (manager: UserManager) => void manager.signinSilent().catch(() => undefined)],
    ['the network returning', () => window.dispatchEvent(new Event('online'))],
    ['the tab seen again', () => document.dispatchEvent(new Event('visibilitychange'))],
  ])('once given up, %s sends a new one at once', async (_, ask) => {
    answer = unending;
    const { manager } = await open(90);
    await pass(212_000);
    expect(sent.length).toBe(1);
    answer = renewed;
    await act(async () => {
      ask(manager);
    });
    await pass();
    expect(sent.length).toBe(2);
    expect(stored()).toMatchObject({ refresh_token: 'refresh-2' });
  });

  // The library would cut a request off after 10 s of its own, and a refresh
  // token is taken once: the answer given up on may carry the only one left.
  it('the request is cut off after the same 3 min, not before', async () => {
    answer = 'silence';
    await open(90);
    await toFirstRenewal();
    await pass(170_000);
    expect(signals[0]?.aborted).toBe(false);
    await pass(10_000);
    expect(signals[0]?.aborted).toBe(true);
  });

  // Its headers came in time, so nothing cut it off.
  it('a late answer of the one given up is still kept', async () => {
    let body!: ReadableStreamDefaultController<Uint8Array>;
    answer = () =>
      new Response(new ReadableStream<Uint8Array>({ start: (controller) => void (body = controller) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    await open(90);
    await toFirstRenewal();
    await pass(185_000);
    await act(async () => {
      body.enqueue(new TextEncoder().encode(await renewed().text()));
      body.close();
    });
    await vi.waitFor(() => expect(stored()).toMatchObject({ access_token: token(2), refresh_token: 'refresh-2' }));
    expect(app()).not.toBeNull();
  });
});

describe('two tabs that send the same refresh token', () => {
  /** A service that takes a refresh token once: the tokens come after
   *  `tokensIn`, the second use's refusal after `refusalIn`. */
  const takenOnce = (tokensIn: number, refusalIn: number) => {
    let taken = false;
    return () => {
      const [what, ms] = taken ? [refused, refusalIn] : [renewed, tokensIn];
      taken = true;
      return new Promise<Response>((resolve) => setTimeout(() => resolve(what()), ms));
    };
  };

  /** A second tab on the same storage, with no screen of its own. */
  async function otherTab(): Promise<UserManager> {
    vi.resetModules();
    const { buildOidcConfig } = await import('./oidc');
    const manager = buildOidcConfig(CONFIG).userManager!;
    opened.push(manager);
    return manager;
  }

  // The refusal costs less than new tokens, so it may well come first.
  it.each([
    ['before', 0, 300],
    ['after', 300, 0],
  ])('the other tab’s tokens stored %s this one’s refusal: both stay signed in', async (_, tokensIn, refusalIn) => {
    answer = takenOnce(tokensIn, refusalIn);
    const { manager } = await open(3600);
    const other = await otherTab();
    const winner = other.signinSilent();
    const loser = manager.signinSilent().then(
      (user) => user?.refresh_token,
      (error: Error) => error.message,
    );
    await pass(3_000);
    expect(await winner).toMatchObject({ refresh_token: 'refresh-2' });
    expect(await loser).toBe('refresh-2');
    expect(sent.length).toBe(2);
    expect(stored()).toMatchObject({ access_token: token(2), refresh_token: 'refresh-2' });
    expect(signInFailed()).toBeNull();
    expect(app()).not.toBeNull();
    expect(went).toEqual([]);
  });
});

describe('an answer about a sign-in that is gone', () => {
  const ANSWERS: Array<[string, () => Response]> = [
    ['new tokens', renewed],
    ['a refusal', refused],
    ['nothing usable', page(503)],
  ];

  /** The automatic renewal of anna's sign-in is out; `meanwhile` changes the
   *  store, as another tab would; then the answer comes. */
  async function answeredAfter(what: () => Response, meanwhile: () => void) {
    answer = 'silence';
    await open(90);
    await toFirstRenewal();
    meanwhile();
    await act(async () => answerLate(what));
    await pass(3_000);
  }

  it.each(ANSWERS)('signed out in another tab meanwhile: %s stores nothing', async (_, what) => {
    await answeredAfter(what, () => localStorage.removeItem(KEY));
    expect(stored()).toBeNull();
    expect(signInFailed()).toBeNull();
    await pass(600_000);
    expect(sent.length).toBe(1);
  });

  // Loaded, it would read as signed out, and the gate would go to sign-in
  // while the service may be out of reach.
  it.each(ANSWERS)('the sign-in stored meanwhile has run out: %s loads nothing, and it is renewed', async (_, what) => {
    const lapsed = { access_token: token(5), refresh_token: 'refresh-5' };
    await answeredAfter(what, () =>
      localStorage.setItem(KEY, JSON.stringify({ ...stored(), ...lapsed, expires_at: Math.floor(Date.now() / 1000) - 10 })),
    );
    expect(went).toEqual([]);
    expect(app()).not.toBeNull();
    expect(signInFailed()).toBeNull();
    expect(stored()).toMatchObject(lapsed);
    answer = renewed;
    await pass(10_000);
    expect(sent.length).toBe(2);
    expect(stored()).toMatchObject({ access_token: token(2), refresh_token: 'refresh-2' });
    expect(app()).not.toBeNull();
  });

  it.each(ANSWERS)('another account signed in meanwhile: %s leaves that sign-in', async (_, what) => {
    const bob = { access_token: token(1, 'bob'), refresh_token: 'bob-1', profile: { sub: 'bob' } };
    await answeredAfter(what, () =>
      localStorage.setItem(KEY, JSON.stringify({ ...stored(), ...bob, expires_at: Math.floor(Date.now() / 1000) + 3600 })),
    );
    expect(stored()).toMatchObject(bob);
    expect(signInFailed()).toBeNull();
    await pass(600_000);
    expect(sent.length).toBe(1);
  });
});

describe('the app’s renewals', () => {
  // RenewingUserManager puts its own _useRefreshToken in the place of the
  // library's: a copy of it with one check added.
  it('oidc-client-ts is the version that copy was made from', () => {
    expect(
      Version,
      'oidc-client-ts changed: compare _useRefreshToken in src/auth/renewingUserManager.ts with the new version’s, then name that version here',
    ).toBe('3.5.0');
  });

  it('who asks while a renewal is under way gets it too: the refresh token goes out once', async () => {
    answer = 'silence';
    const { manager } = await open(3600);
    const first = manager.signinSilent().catch((e: Error) => e.name);
    const second = manager.signinSilent().catch((e: Error) => e.name);
    await vi.waitFor(() => expect(sent.length).toBe(1));
    await pass(31_000);
    expect(await first).toBe('RenewalUnanswered');
    expect(await second).toBe('RenewalUnanswered');
    expect(sent.length).toBe(1);
  });

  it('a sign-in without a refresh token is renewed by the sign-in page, and reported as before', async () => {
    const { manager } = await open(3600);
    localStorage.setItem(KEY, JSON.stringify({ ...stored(), refresh_token: undefined }));
    (manager as unknown as { _iframeNavigator: unknown })._iframeNavigator = {
      prepare: async () => ({
        navigate: async () => {
          throw Object.assign(new Error('login_required'), { name: 'ErrorResponse', error: 'login_required' });
        },
        close: () => undefined,
      }),
    };
    const failed = manager.signinSilent().catch((e: Error) => e.name);
    await vi.waitFor(async () => expect(await failed).toBe('ErrorResponse'));
    await pass(600_000);
    expect(sent.length).toBe(0);
  });
});

describe('an automatic renewal that is refused', () => {
  it.each([
    ['400 invalid_grant', refused],
    ['401 invalid_grant', json(401, { error: 'invalid_grant' })],
  ])('%s: sign-in failed, with sign in again, and no second try', async (_, what) => {
    answer = what;
    await open(90);
    await pass(36_000);
    expect(signInFailed()).not.toBeNull();
    expect(screen.queryByText('sign in again')).not.toBeNull();
    await pass(600_000);
    expect(sent.length).toBe(1);
    expect(went).toEqual([]);
  });
});

describe('a screen answered 401', () => {
  async function withScreen() {
    const opened = await open(3600);
    const { HttpError } = await import('../lib/loadFailure');
    const retried = vi.fn();
    const error = new HttpError(401);
    const show = () =>
      opened.show(<opened.CouldntLoad title="couldn't load the movies" error={error} onRetry={retried} />);
    return { ...opened, retried, show };
  }

  it.each(NOT_ANSWERED)('%s: "Can’t reach the server.", no way to sign-in taken by itself', async (_, what) => {
    answer = what;
    const { show } = await withScreen();
    await show();
    await pass();
    expect(screen.queryByText("Can't reach the server.")).not.toBeNull();
    expect(signInFailed()).toBeNull();
    expect(went).toEqual([]);
  });

  it('no answer at all: "Can’t reach the server." after 30 s, not before', async () => {
    answer = 'silence';
    const { show } = await withScreen();
    await show();
    await vi.waitFor(() => expect(sent.length).toBe(1));
    await pass(25_000);
    expect(screen.queryByText("Can't reach the server.")).toBeNull();
    await pass(6_000);
    expect(screen.queryByText("Can't reach the server.")).not.toBeNull();
    expect(went).toEqual([]);
  });

  it('loads again once a later try is answered', async () => {
    answer = page(503);
    const { show, retried } = await withScreen();
    await show();
    await pass();
    expect(retried).not.toHaveBeenCalled();
    answer = renewed;
    await pass(5_000);
    expect(retried).toHaveBeenCalledTimes(1);
    expect(went).toEqual([]);
  });

  it('invalid_grant: to sign-in, once', async () => {
    answer = refused;
    const { show } = await withScreen();
    await show();
    await pass(3_000);
    expect(went.length).toBe(1);
    await pass(600_000);
    expect(went.length).toBe(1);
    expect(went[0].startsWith(`${ISSUER}/auth`)).toBe(true);
    expect(sent.length).toBe(1);
  });
});
