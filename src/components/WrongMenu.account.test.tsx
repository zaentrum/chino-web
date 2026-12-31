// The wrong-title item and the account of the tab (change 6.C31). A file of its
// own: a tab that leaves for another account stays leaving, so these two run in
// the order they stand in.

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tabLoaded } from '../auth/tabAccount';
import { loadRuntimeConfig } from '../lib/runtimeConfig';
import { wrongShown } from '../lib/wrongTitle';
import { pass, serve } from '../test/server';
import { WrongMenu } from './WrongMenu';

const tokenOf = (sub: string) => `header.${btoa(JSON.stringify({ sub }))}.signature`;

/** Who the provider holds as signed in. */
const signedIn = vi.hoisted(() => ({ isLoading: false, isAuthenticated: true, user: { access_token: '' } }));
vi.mock('react-oidc-context', () => ({ useAuth: () => signedIn }));

/** The presses as sent, and the answer of the oldest one held. */
let presses: string[] = [];
let held: ((state: string) => void)[] = [];

async function open() {
  serve((_method, path) => (path === '/api/config' ? { body: { features: { wrongTitle: true } } } : undefined));
  const server = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (!input.endsWith('/wrong')) return server(input, init);
    presses.push(`${init!.method} ${(init!.headers as Record<string, string>).Authorization}`);
    const state = await new Promise<string>((resolve) => held.push(resolve));
    return { status: 200, ok: true, json: async () => ({ state }) } as Response;
  });
  await loadRuntimeConfig();
  const view = render(<WrongMenu id="m1" kind="movie" name="Gravel Lantern" of={{ wrong: null }} />);
  await pass();
  fireEvent.click(view.getByRole('button', { name: 'more for Gravel Lantern' }));
  await pass();
  return view;
}

const press = async (view: Awaited<ReturnType<typeof open>>) => {
  fireEvent.click(view.getByRole('menuitem'));
  await pass();
};

describe('6.C31: the wrong title and another account in the tab', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    presses = [];
    held = [];
  });

  it('sends nothing with the bearer of an account the tab was not loaded for', async () => {
    vi.useFakeTimers();
    tabLoaded(tokenOf('anna'));
    // The provider holds the other account before the tab has loaded anew.
    signedIn.user = { access_token: tokenOf('bob') };
    const view = await open();
    await press(view);
    expect(presses).toEqual([]);
    expect(view.getByRole('menuitem').textContent).toBe('wrong movie · not sent');
  });

  it('keeps nothing of the account before, not even its late answer', async () => {
    vi.useFakeTimers();
    // What jsdom says of a page that loads anew.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    signedIn.user = { access_token: tokenOf('anna') };
    const view = await open();
    await press(view);
    expect(presses).toEqual([`PUT Bearer ${tokenOf('anna')}`]);
    expect(view.getByRole('menuitem').textContent).toBe('wrong movie · reported');

    signedIn.user = { access_token: tokenOf('bob') };
    await act(async () => tabLoaded(tokenOf('bob')));
    expect(view.getByRole('menuitem').textContent).toBe('wrong movie');
    await act(async () => held.shift()!('reported'));
    await pass();
    expect(view.getByRole('menuitem').textContent).toBe('wrong movie');
    expect(wrongShown('m1')).toEqual({ state: null, failed: false });
    // And the page that is leaving writes nothing under the new one.
    await press(view);
    expect(presses).toHaveLength(1);
  });
});
