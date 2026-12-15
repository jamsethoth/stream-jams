/** Retry ceiling after consecutive refresh failures. */
export const maxStatusPollBackoffMs = 15_000;

export interface StatusPollOptions<T> {
  readonly load: () => Promise<T>;
  readonly intervalMs: number;
  /** Fetch at start. Pages that load their first view themselves pass false and poll from the first interval. */
  readonly immediate?: boolean;
  /** False while a page command is in flight: holds scheduled ticks and the refresh on tab return. */
  readonly canPoll?: () => boolean;
  /** False while status is settled: skips scheduled ticks only, so a tab return still refreshes and a failed refresh still retries. */
  readonly needsPolling?: () => boolean;
  readonly onValue: (value: T) => void;
  /** `failures` counts consecutive failures, from 1. */
  readonly onError: (cause: unknown, failures: number) => void;
}

export interface StatusPoll {
  /** Fetches now and discards any in-flight response. Resolves when this request settles. */
  refresh(): Promise<void>;
  /** Discards an in-flight response, for example after a command applied newer state. */
  invalidate(): void;
  /** The page applied a fresh server response itself: discards an in-flight response and ends any error backoff. */
  markFresh(): void;
  stop(): void;
}

/**
 * One runtime-status polling loop: polls at the page's interval while the document is visible, refreshes at once
 * when it becomes visible again, never overlaps requests, applies only the latest request's response, and doubles
 * the delay after each failure up to {@link maxStatusPollBackoffMs}.
 */
export function startStatusPoll<T>(options: StatusPollOptions<T>): StatusPoll {
  const { load, intervalMs, immediate = true, canPoll, needsPolling, onValue, onError } = options;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Promise<void> | null = null;
  let latest = 0;
  let failures = 0;

  const hidden = () => document.visibilityState === "hidden";
  const clear = () => { if (timer !== null) clearTimeout(timer); timer = null; };
  const delay = () => failures === 0 ? intervalMs : Math.max(intervalMs, Math.min(intervalMs * 2 ** (failures - 1), maxStatusPollBackoffMs));
  const schedule = () => {
    clear();
    if (!stopped && !hidden()) timer = setTimeout(tick, delay());
  };
  const tick = () => {
    timer = null;
    // An in-flight request schedules the next tick when it settles; becoming visible resumes a hidden document.
    if (stopped || pending !== null || hidden()) return;
    if (canPoll?.() === false || (failures === 0 && needsPolling?.() === false)) schedule(); else void request();
  };
  const request = (): Promise<void> => {
    clear();
    const id = ++latest;
    const promise: Promise<void> = load().then(
      (value) => { if (!stopped && id === latest) { failures = 0; onValue(value); } },
      (cause: unknown) => { if (!stopped && id === latest) { failures += 1; onError(cause, failures); } }
    ).finally(() => {
      if (pending !== promise) return;
      pending = null;
      schedule();
    });
    pending = promise;
    return promise;
  };
  // Never waits behind an in-flight request: a hung poll must not block an explicit refresh.
  const refresh = () => stopped ? Promise.resolve() : request();
  const onVisibility = () => {
    if (stopped) return;
    if (hidden()) clear(); else if (canPoll?.() === false) schedule(); else void refresh();
  };

  document.addEventListener("visibilitychange", onVisibility);
  // A hidden document waits for the visibility listener to fetch on return.
  if (immediate && !hidden()) void request(); else schedule();
  return {
    refresh,
    invalidate: () => { latest += 1; },
    markFresh: () => {
      latest += 1;
      failures = 0;
      if (timer !== null) schedule();
    },
    stop: () => {
      stopped = true;
      latest += 1;
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
    }
  };
}
