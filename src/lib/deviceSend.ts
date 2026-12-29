// A press of the bar's button, sent to another of the person's devices
// (spec/portal/people.md, A person's own devices; chino/casting.md 14.7.11):
// once, with nothing kept of it where the device doesn't answer in 3 seconds,
// so that nothing happens there later. No React: deviceSend.test.ts runs it
// under node --test.

import { outcomeOf, type AskOutcome } from './deviceBar.ts';

export const askUrl = (ref: string) => `/api/v1/me/devices/${encodeURIComponent(ref)}/ask`;

/** No answer this long after the press: the device doesn't answer. */
export const ASK_MS = 3_000;

export interface AskDeps {
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** The bearer a request may go with now. */
  bearer(): string | undefined;
  /** A new one, after the server refused this: undefined where the sign-in
   *  gives none. */
  renewBearer(): Promise<string | undefined>;
}

/** Asks the device `ref` to play or pause; `by` is this browser's own ref,
 *  which names it there. */
export async function sendAsk(deps: AskDeps, ref: string, act: 'play' | 'pause', by: string | null): Promise<AskOutcome> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<AskOutcome>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve('no_answer');
    }, ASK_MS);
  });
  const post = (bearer: string) =>
    deps.fetch(askUrl(ref), {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(by ? { by, do: act } : { do: act }),
      signal: abort.signal,
    });
  const send = async (): Promise<AskOutcome> => {
    const bearer = deps.bearer();
    if (!bearer) return 'no_answer';
    let res = await post(bearer);
    if (res.status === 401) {
      const next = await deps.renewBearer();
      if (!next || abort.signal.aborted) return 'no_answer';
      res = await post(next);
    }
    const body = res.status === 409 ? ((await res.json().catch(() => null)) as { reason?: unknown } | null) : null;
    return outcomeOf(res.status, body?.reason);
  };
  try {
    return await Promise.race([send().catch((): AskOutcome => 'no_answer'), late]);
  } finally {
    clearTimeout(timer);
  }
}
