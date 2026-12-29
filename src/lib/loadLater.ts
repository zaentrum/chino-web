// A part of the app fetched after the first load, by hand and not with
// React.lazy: where the fetch fails (no network, or a release has replaced the
// files) React.lazy brings the whole app down. Here nothing is shown, nothing
// is thrown, and the next call asks again.
//
// No React: loadLater.test.ts runs it under node --test.

export interface Later<T> {
  /** The part, null until a load has brought it. */
  get(): T | null;
  /** Asks for it unless it is here or on its way; whether it is here. */
  load(): Promise<boolean>;
}

export function loadLater<T>(fetch: () => Promise<{ default: T }>): Later<T> {
  let got: T | null = null;
  let loading: Promise<boolean> | null = null;
  return {
    get: () => got,
    load: () =>
      (loading ??= fetch().then(
        (module) => {
          got = module.default;
          return true;
        },
        () => {
          loading = null;
          return false;
        },
      )),
  };
}
