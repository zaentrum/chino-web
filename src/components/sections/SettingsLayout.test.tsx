// The settings page every chino app has (docs/chino, settings 16.3, 16.4):
// its groups and their order, what each holds, and what each control sends.

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import list from '../../../harness/recorded/list.json';
import { TOKEN } from '../../test/auth';
import { SILENCE, pass, serve, setVisibility } from '../../test/server';

vi.mock('react-oidc-context', () => import('../../test/auth'));

const ALL = { feedback: true, watchlist_kinds: true, home_rows: true, extensions: true, playback_settings: true };

let kept: Record<string, unknown>;
let bodies: string[];
let store: Map<string, string>;

/** The settings page of a server with `features`; each test gets the app's
 *  modules anew. `subtitles` are the languages the server names; `sync` reads
 *  the settings again as the app comes to the front, as the app does;
 *  `unanswered` leaves every read of the settings without an answer,
 *  `refused` answers every change with a failure. */
async function settingsPage(
  features: Record<string, boolean> = ALL,
  { openAt = '', subtitles = ['en', 'de'], sync = false, unanswered = false, refused = false } = {},
) {
  serve((method, path) => {
    if (path === '/api/config') return { body: { oidcEnabled: true, oidcIssuer: 'https://sign-in.example', features } };
    if (path.startsWith('/api/portal/contributions/chino?')) return { body: list.body };
    if (path === '/api/v1/subtitles/languages') return { body: { languages: subtitles } };
    if (path === '/api/v1/me/settings') {
      if (method === 'GET' && unanswered) return SILENCE;
      if (method === 'PATCH' && refused) return { status: 500 };
      return { body: kept };
    }
    return undefined;
  });
  const served = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      bodies.push(String(init.body));
      const sent = JSON.parse(String(init.body));
      if (!('home_rows_hidden' in sent)) Object.assign(kept, sent);
    }
    return served(input, init);
  });
  const { loadRuntimeConfig } = await import('../../lib/runtimeConfig');
  const { useContributionsReading } = await import('../../hooks/useContributions');
  const { openSettingsAt } = await import('../../lib/settingsTarget');
  const { SettingsPage } = await import('./SettingsPage');
  await loadRuntimeConfig();
  if (openAt) openSettingsAt(openAt);
  const { PlaybackSettingsSync } = await import('../../hooks/usePlaybackSettings');
  function Page() {
    useContributionsReading();
    return (
      <>
        {sync && <PlaybackSettingsSync />}
        <SettingsPage />
      </>
    );
  }
  render(<Page />);
  await pass(250);
}

const groups = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const group = (name: string) => within(screen.getByRole('heading', { level: 2, name }).closest('section')!);
const switches = () => screen.getAllByRole('switch').map((s) => s.closest('label')!.textContent);
const select = (name: string) => screen.getByRole('combobox', { name }) as HTMLSelectElement;
const options = (name: string) => [...select(name).options].map((o) => o.textContent);
const press = async (el: Element) => {
  await act(async () => void fireEvent.click(el));
  await pass(10);
};
const focus = async (name: string) => {
  await act(async () => select(name).focus());
};
const blur = async (name: string) => {
  await act(async () => select(name).blur());
};
const pick = async (name: string, value: string) => {
  await act(async () => void fireEvent.change(select(name), { target: { value } }));
  await pass(10);
};
/** The settings as changed on another device, read as the app comes to the
 *  front. */
const changedElsewhere = async (fields: Record<string, unknown>) => {
  Object.assign(kept, fields);
  await setVisibility('visible');
  await pass(10);
};
/** The language a list offers first, after "Original" or "off". */
const first = (name: string) => options(name)[1];

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  kept = {
    language: null,
    watchlist_by_kind: false,
    home_rows_hidden: [],
    audio_language: null,
    subtitle_language: null,
    auto_skip_intro: null,
    auto_play_next: null,
    countdown_seconds: null,
  };
  bodies = [];
  store = new Map([['oidc.user:https://sign-in.example:chino', JSON.stringify({ access_token: TOKEN })]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-CH']);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('16.C1: the groups in their order, in lowercase', async () => {
  await settingsPage();
  expect(groups()).toEqual(['language', 'binge watching', 'watchlist', 'home rows', 'feedback', 'addons', 'about']);
});

test('16.C1: a server without reports, addons, lists by kind or rows of home leaves those groups out', async () => {
  await settingsPage({ playback_settings: true });
  expect(groups()).toEqual(['language', 'binge watching', 'about']);
  expect(screen.queryByRole('button', { name: 'report a bug' })).toBeNull();
});

test('16.4.9: a server without playback_settings has the same settings, kept on the device', async () => {
  await settingsPage({});
  expect(groups()).toEqual(['language', 'binge watching', 'about']);
  await press(screen.getByRole('switch', { name: 'Auto-skip intros' }));
  expect(bodies).toEqual([]);
  expect(JSON.parse(store.get('chino:settings:v1')!).binge).toMatchObject({ autoSkipIntro: false });
});

test('16.C2, 16.C3: one group language with two selects, the languages in their order', async () => {
  await settingsPage();
  expect(group('language').getAllByRole('combobox')).toHaveLength(2);
  expect(options('Audio').slice(0, 2)).toEqual(['Original', 'German']);
  expect(options('Subtitles')).toEqual(['off', 'English', 'German']);
  expect(group('language').queryByRole('button')).toBeNull();
});

test('16.C4: two switches and the countdown, 1 s to 15 s, 3 s at first; nothing skips the credits', async () => {
  store.set('chino:settings:v1', JSON.stringify({ binge: { autoSkipCredits: true } }));
  await settingsPage();
  const binge = group('binge watching');
  expect(binge.getAllByRole('switch').map((s) => s.closest('label')!.textContent)).toEqual(['Auto-skip intros', 'Auto-play next episode']);
  const countdown = 'Countdown before skip or next episode';
  expect(options(countdown)).toEqual(Array.from({ length: 15 }, (_, i) => `${i + 1} s`));
  expect(select(countdown).value).toBe('3');
  expect(screen.queryByText(/credits/i)).toBeNull();
});

test('16.C7: feedback holds report a bug alone, and it opens the dialog', async () => {
  await settingsPage();
  const feedback = group('feedback');
  expect(feedback.getAllByRole('button').map((b) => b.textContent)).toEqual(['report a bug']);
  await press(feedback.getByRole('button'));
  // The dialog's title, a heading of its own on top of the page.
  expect(screen.getByRole('heading', { level: 2, name: 'report a bug' })).toBeTruthy();
});

test('16.C8: about holds Version, then Privacy policy, which opens in a new tab', async () => {
  await settingsPage();
  const about = group('about');
  const link = about.getByRole('link', { name: 'Privacy policy' });
  expect(link.getAttribute('href')).toBe('https://zaentrum.github.io/docs/privacy/');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toContain('noopener');
  expect(about.getByRole('term').compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('16.C35: every on/off setting is a switch, its name before it on the line, named by it', async () => {
  await settingsPage();
  expect(switches()).toEqual([
    'Auto-skip intros',
    'Auto-play next episode',
    'Separate movies and shows',
    'continue watching',
    'next up',
    'recently added movies',
    'recently added shows',
    'top rated',
  ]);
  expect(screen.queryAllByRole('checkbox')).toEqual([]);
  for (const box of screen.getAllByRole('switch')) {
    const line = box.closest('label')!;
    expect(line.firstElementChild!.textContent).toBe(line.textContent);
    expect(line.firstElementChild!.contains(box)).toBe(false);
  }
});

test('16.C36: a setting is its name and its value or state, with no line under it or its group', async () => {
  await settingsPage();
  const words = (name: string) => screen.getByRole('heading', { level: 2, name }).closest('section')!.textContent;
  expect(words('watchlist')).toBe('watchlistSeparate movies and shows');
  expect(words('home rows')).toBe('home rowscontinue watchingnext uprecently added moviesrecently added showstop rated');
  expect(words('feedback')).toBe('feedbackreport a bug');
  for (const control of [...screen.getAllByRole('combobox'), ...screen.getAllByRole('switch')]) {
    expect(control.getAttribute('aria-describedby')).toBeNull();
  }
  expect(document.body.textContent).not.toMatch(/you pick here|Seconds the player|What the people who run|Your choice goes|Reports go to/);
});

test("19.10: an addon's row is its name and, as its value, what it adds", async () => {
  await settingsPage();
  const rows = group('addons').getAllByRole('listitem');
  for (const row of rows) {
    const [name, value] = [...row.children].map((c) => c.textContent!);
    expect(name).not.toBe('');
    expect(value).toMatch(/^(search|a title's page|pages)(, (search|a title's page|pages))*$/);
  }
});

test('each switch sends what it sent before', async () => {
  await settingsPage();
  await press(screen.getByRole('switch', { name: 'Separate movies and shows' }));
  await press(screen.getByRole('switch', { name: 'top rated' }));
  expect(bodies).toEqual(['{"watchlist_by_kind":true}', '{"home_rows_hidden":{"add":["top-rated"],"remove":[]}}']);
});

test('4.C26: manage home opens settings at the group home rows', async () => {
  // jsdom lays nothing out, so it has nothing to scroll.
  Element.prototype.scrollIntoView = vi.fn();
  await settingsPage(ALL, { openAt: 'home' });
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'home rows' }));
});

test('16.C3: a list with the focus keeps its order through two changes, and is ordered anew as it loses it', async () => {
  await settingsPage();
  await focus('Audio');
  const before = options('Audio');
  for (const value of ['es', 'sv']) {
    await pick('Audio', value);
    expect(options('Audio')).toEqual(before);
    expect(select('Audio').value).toBe(value);
  }
  await blur('Audio');
  expect(first('Audio')).toBe('Swedish');
  expect(select('Audio').value).toBe('sv');
});

test('16.C3: the same for Subtitles where the server names no languages', async () => {
  await settingsPage(ALL, { subtitles: [] });
  await focus('Subtitles');
  const before = options('Subtitles');
  for (const value of ['es', 'sv']) {
    await pick('Subtitles', value);
    expect(options('Subtitles')).toEqual(before);
    expect(select('Subtitles').value).toBe(value);
  }
  await blur('Subtitles');
  expect(first('Subtitles')).toBe('Swedish');
  expect(select('Subtitles').value).toBe('sv');
});

test('16.4.9: a change from elsewhere orders a list without the focus, and leaves the order of one with it', async () => {
  kept.audio_language = 'sv';
  await settingsPage(ALL, { sync: true });
  // It arrived after the page was drawn.
  expect(first('Audio')).toBe('Swedish');
  await focus('Audio');
  const before = options('Audio');
  await changedElsewhere({ audio_language: 'es' });
  expect(options('Audio')).toEqual(before);
  expect(select('Audio').value).toBe('es');
  await blur('Audio');
  expect(first('Audio')).toBe('Spanish');
  await changedElsewhere({ audio_language: 'sk' });
  expect(first('Audio')).toBe('Slovak');
  expect(select('Audio').value).toBe('sk');
});

test('16.C3: a language listed only because it is set stays, and a new one is added at the end, while the list has the focus', async () => {
  // Swiss German is none of the languages every list carries.
  kept.audio_language = 'gsw';
  await settingsPage(ALL, { sync: true });
  await focus('Audio');
  const before = options('Audio');
  expect(before).toContain('Swiss German');
  await pick('Audio', 'sv');
  expect(options('Audio')).toEqual(before);
  await blur('Audio');
  expect(options('Audio')).not.toContain('Swiss German');

  await focus('Audio');
  const without = options('Audio');
  await changedElsewhere({ audio_language: 'gsw' });
  expect(options('Audio')).toEqual([...without, 'Swiss German']);
  expect(select('Audio').value).toBe('gsw');
});

/** The switches that wait for a read: one of the watchlist, one of home. */
const WAITING = ['Separate movies and shows', 'top rated'];

test('a switch still being read takes no press', async () => {
  await settingsPage(ALL, { unanswered: true });
  for (const name of WAITING) await press(screen.getByRole('switch', { name }));
  expect(bodies).toEqual([]);
});

test('a switch still being read says so: busy, and not to be pressed', async () => {
  await settingsPage(ALL, { unanswered: true });
  for (const name of WAITING) {
    const control = screen.getByRole('switch', { name });
    expect(control.getAttribute('aria-busy'), name).toBe('true');
    expect(control.getAttribute('aria-disabled'), name).toBe('true');
    // Not disabled: the keyboard's focus stays on it.
    expect((control as HTMLInputElement).disabled, name).toBe(false);
  }
});

test("16.8: a row of home the server didn't take says so under the group", async () => {
  await settingsPage(ALL, { refused: true });
  expect(group('home rows').queryByRole('alert')).toBeNull();
  await press(screen.getByRole('switch', { name: 'top rated' }));
  expect(group('home rows').getByRole('alert').textContent).toContain("Couldn't save the setting.");
});
