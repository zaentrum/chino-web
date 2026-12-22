// A 503 session_unchecked says the server could not check the session: nothing
// was played and nothing is wrong with the stream. Left to itself hls.js
// counts such answers like any failing request and, after a few, plays a lower
// level or gives up. Here it asks the same address again after the answer's
// Retry-After, for as long as it takes.

import type { ErrorData, HlsConfig } from 'hls.js';
import { refusalCode, retryAfterMs } from './playSession.ts';

/** hls.js's NetworkErrorAction.RetryRequest, a const enum of its types. */
const RETRY_REQUEST = 5;
/** The wait where an answer names none. */
const WAIT_MS = 1_000;

/** The wait before the request of `data` is made again, in ms; null where it
 *  was not refused as unchecked. */
function uncheckedWait(data: ErrorData): number | null {
  const xhr = data.networkDetails as Partial<XMLHttpRequest> | null | undefined;
  if (data.response?.code !== 503 || refusalCode(xhr) !== 'session_unchecked') return null;
  return retryAfterMs(xhr?.getResponseHeader?.('Retry-After')) ?? WAIT_MS;
}

type Controller = HlsConfig['errorController'];
type OnError = (this: unknown, event: unknown, data: ErrorData) => void;

/** hls.js's error controller (`base`), but for such an answer: no count, no
 *  other level, no failure. A fatal one - a master playlist - is the
 *  player's. */
export function sessionErrorController(base: Controller): Controller {
  class SessionErrors extends base {}
  const prototype = SessionErrors.prototype as unknown as { onError: OnError };
  const inherited = prototype.onError;
  prototype.onError = function (event, data) {
    const wait = data.fatal ? null : uncheckedWait(data);
    if (wait === null) {
      inherited.call(this, event, data);
      return;
    }
    data.errorAction = {
      action: RETRY_REQUEST as number,
      flags: 0 as number,
      retryCount: 0,
      retryConfig: { maxNumRetry: Infinity, retryDelayMs: wait, maxRetryDelayMs: wait, backoff: 'linear' },
    } as ErrorData['errorAction'];
  };
  return SessionErrors;
}
