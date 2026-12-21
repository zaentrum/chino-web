// The server of the tests with a DOM, in place of fetch, and the clock they
// move by hand: a test answers each request, reads what was asked, and lets
// time pass with vi's fake timers - never a real wait.

import { act } from '@testing-library/react';
import { vi } from 'vitest';

export interface Answer {
  status?: number;
  body?: unknown;
}

/** Never answered. */
export const SILENCE = 'silence';

/**
 * Answers every fetch with `route`; a request it has no answer for is a 404.
 * The list holds what was asked, "GET /path?query", in the order asked.
 */
export function serve(route: (method: string, path: string) => Answer | typeof SILENCE | undefined): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    asked.push(`${method} ${input}`);
    const answer = route(method, input) ?? { status: 404 };
    if (answer === SILENCE) return new Promise<never>(() => {});
    const status = answer.status ?? 200;
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => structuredClone(answer.body),
    };
  });
  return asked;
}

/** Lets `ms` pass, with what the page does meanwhile. */
export async function pass(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** The page goes to the background, or is seen again. */
export async function setVisibility(state: 'visible' | 'hidden'): Promise<void> {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
  });
}
