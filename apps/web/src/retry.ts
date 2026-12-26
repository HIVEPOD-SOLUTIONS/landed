// Keeps asking until it gets an answer. The web app needs GET /v1/info before most pages can draw: the zones, the token,
// the rules. When that one request fails (the API is starting, or its own call to Stellar failed for a moment) the page
// used to stay empty until the person reloaded it. This tries again, by itself, for as long as the page is open.

export interface Loader {
  /** Ask again now, without waiting for the timer (the tab came back, or the network did). Does nothing once it has worked. */
  retryNow: () => void;
  /** Stop for good: the page that wanted the answer is gone. */
  stop: () => void;
}

/** After a failure wait 2 s, then 4 s, 8 s, and 15 s from then on. */
export const RETRY_DELAYS_MS = [2000, 4000, 8000, 15000];

/**
 * Call `load` until it works, then call `onValue` once and stop. After each failure call `onFail` and wait before the next
 * try. At most one call to `load` is in flight at a time. `setTimer` and `clearTimer` can be replaced by a test.
 */
export function loadUntilItWorks<T>(o: {
  load: () => Promise<T>;
  onValue: (value: T) => void;
  onFail: (failures: number) => void;
  delaysMs?: number[];
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}): Loader {
  const delays = o.delaysMs ?? RETRY_DELAYS_MS;
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  let failures = 0;
  let timer: unknown = null;
  let inFlight = false;
  let finished = false; // it worked, or it was stopped

  const run = (): void => {
    if (finished || inFlight) return;
    timer = null;
    inFlight = true;
    o.load().then(
      (value) => {
        inFlight = false;
        if (finished) return;
        finished = true;
        o.onValue(value);
      },
      () => {
        inFlight = false;
        if (finished) return;
        failures += 1;
        o.onFail(failures);
        const wait = delays[Math.min(failures - 1, delays.length - 1)] ?? 15000;
        timer = setTimer(run, wait);
      },
    );
  };

  run();
  return {
    retryNow: () => {
      if (finished || inFlight) return;
      if (timer !== null) clearTimer(timer);
      run();
    },
    stop: () => {
      finished = true;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
  };
}
