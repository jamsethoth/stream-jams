import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { startStatusPoll, type StatusPoll } from "./status-poll.js";

export interface StatusPollState<T, E> {
  readonly value: T | null;
  readonly loading: boolean;
  readonly error: E | null;
  /** A refresh failed while an older value is still shown. */
  readonly stale: boolean;
  readonly refresh: () => Promise<void>;
  /** Discards an in-flight response after the page applied newer state itself. */
  readonly invalidate: () => void;
  /** After the page applied a fresh server response itself: discards an in-flight response, clears the error and ends backoff. */
  readonly markFresh: () => void;
}

export interface UseStatusPollOptions<T, E> {
  readonly intervalMs: number;
  readonly immediate?: boolean;
  readonly canPoll?: () => boolean;
  readonly needsPolling?: () => boolean;
  /** Builds the page's error outside render, once per outage: later consecutive failures keep the first error and its reference. */
  readonly toError: (cause: unknown, hasValue: boolean) => E;
  /** For pages that merge polled status into their own state. */
  readonly onValue?: (value: T) => void;
}

interface Snapshot<T, E> { readonly value: T | null; readonly loading: boolean; readonly error: E | null }

/**
 * Polls `load` every `intervalMs` through {@link startStatusPoll}. A null `load` stops polling; a new `load` restarts
 * it with a cleared value, so pass a stable callback.
 */
export function useStatusPoll<T, E>(load: (() => Promise<T>) | null, options: UseStatusPollOptions<T, E>): StatusPollState<T, E> {
  const { intervalMs, immediate = true } = options;
  const [snapshot, setSnapshot] = useState<Snapshot<T, E>>(() => ({ value: null, loading: load !== null && immediate, error: null }));
  const latestOptions = useRef(options);
  useLayoutEffect(() => { latestOptions.current = options; });
  const poll = useRef<StatusPoll | null>(null);

  useEffect(() => {
    const reset = { value: null, loading: load !== null && immediate, error: null };
    setSnapshot((current) => current.value === null && current.error === null && current.loading === reset.loading ? current : reset);
    if (load === null) return;
    let hasValue = false;
    const handle = startStatusPoll({
      load,
      intervalMs,
      immediate,
      canPoll: () => latestOptions.current.canPoll?.() ?? true,
      needsPolling: () => latestOptions.current.needsPolling?.() ?? true,
      onValue: (value) => {
        hasValue = true;
        setSnapshot({ value, loading: false, error: null });
        latestOptions.current.onValue?.(value);
      },
      onError: (cause, failures) => {
        if (failures > 1) return;
        const error = latestOptions.current.toError(cause, hasValue);
        setSnapshot((current) => ({ ...current, loading: false, error }));
      }
    });
    poll.current = handle;
    return () => { handle.stop(); if (poll.current === handle) poll.current = null; };
  }, [load, intervalMs, immediate]);

  const refresh = useCallback(() => poll.current?.refresh() ?? Promise.resolve(), []);
  const invalidate = useCallback(() => { poll.current?.invalidate(); }, []);
  const markFresh = useCallback(() => {
    poll.current?.markFresh();
    setSnapshot((current) => current.error === null ? current : { ...current, error: null });
  }, []);
  return { ...snapshot, stale: snapshot.error !== null && snapshot.value !== null, refresh, invalidate, markFresh };
}
