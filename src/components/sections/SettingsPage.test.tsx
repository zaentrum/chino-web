// Settings' group about in a DOM (docs/chino, settings 16.4.6; 16.C8): the
// version this build of the app was given, under the groups.

import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import list from '../../../harness/recorded/list.json';
import { TOKEN } from '../../test/auth';
import { pass, serve } from '../../test/server';

vi.mock('react-oidc-context', () => import('../../test/auth'));

/** The page as the app draws it; each test gets the app's modules anew. */
async function settingsPage({ addons = false } = {}) {
  serve((_method, path) => {
    if (path === '/api/config') return { body: { oidcEnabled: true, oidcIssuer: 'https://sign-in.example', features: { extensions: addons } } };
    if (path.startsWith('/api/portal/contributions/chino?')) return { body: list.body };
    if (path === '/api/v1/subtitles/languages') return { body: { languages: ['en'] } };
    return undefined;
  });
  const { loadRuntimeConfig } = await import('../../lib/runtimeConfig');
  const { useContributionsReading } = await import('../../hooks/useContributions');
  const { SettingsPage } = await import('./SettingsPage');
  await loadRuntimeConfig();
  function Page() {
    useContributionsReading();
    return <SettingsPage />;
  }
  render(<Page />);
  // Until the list of contributions is read.
  await pass(250);
}

/** The names of the groups, as they stand one after the other. */
const groups = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

/** The card of the group about. */
const about = () => within(screen.getByRole('heading', { level: 2, name: 'about' }).closest('section')!);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  // The browser's storage with the sign-in it keeps: the list of
  // contributions is read only for that account.
  const kept = new Map([['oidc.user:https://sign-in.example:chino', JSON.stringify({ access_token: TOKEN })]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test('16.C8: about names the version the app was built as, "Version" and its value', async () => {
  vi.stubEnv('VITE_APP_VERSION', '1.2.3-rc.1');
  await settingsPage();
  expect(about().getByRole('term').textContent).toBe('Version');
  expect(about().getByRole('definition').textContent).toBe('1.2.3-rc.1');
});

test('16.4.6: a build that was given no version says dev', async () => {
  vi.stubEnv('VITE_APP_VERSION', '');
  await settingsPage();
  expect(about().getByRole('definition').textContent).toBe('dev');
});

test('16.3.1: about is the last group, after the addons', async () => {
  await settingsPage({ addons: true });
  expect(groups().slice(-2)).toEqual(['addons', 'about']);
});

test("16.4.5: a report's details name the same version", async () => {
  vi.stubEnv('VITE_APP_VERSION', '1.2.3');
  const { baseContext } = await import('../../lib/errorReporter');
  expect(baseContext().appVersion).toBe('1.2.3');
});
