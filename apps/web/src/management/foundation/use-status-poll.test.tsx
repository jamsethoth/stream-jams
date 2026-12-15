import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStatusPoll } from "./use-status-poll.js";

describe("useStatusPoll", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  const toError = (cause: unknown, hasValue: boolean) => `${hasValue ? "refresh" : "load"}: ${(cause as Error).message}`;

  it("keeps the last value, flags it stale, and builds one error per outage", async () => {
    const load = vi.fn()
      .mockResolvedValueOnce("first")
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("still offline"))
      .mockResolvedValue("second");
    const builder = vi.fn(toError);
    const { result } = renderHook(() => useStatusPoll<string, string>(load, { intervalMs: 1_000, toError: builder }));
    expect(result.current.loading).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current).toMatchObject({ value: "first", loading: false, error: null, stale: false });

    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(result.current).toMatchObject({ value: "first", error: "refresh: offline", stale: true });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(result.current.error).toBe("refresh: offline");
    expect(builder).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(result.current).toMatchObject({ value: "second", error: null, stale: false });
  });

  it("reports a first-load failure without a stale flag", async () => {
    const load = vi.fn().mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useStatusPoll<string, string>(load, { intervalMs: 1_000, toError }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current).toMatchObject({ value: null, loading: false, error: "load: offline", stale: false });
  });

  it("passes values to onValue and clears the error when the page marks state fresh", async () => {
    const onValue = vi.fn();
    const load = vi.fn().mockResolvedValueOnce(1).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(2);
    const { result } = renderHook(() => useStatusPoll<number, string>(load, { intervalMs: 1_000, toError, onValue }));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(onValue).toHaveBeenCalledWith(1);
    expect(result.current.stale).toBe(true);
    act(() => { result.current.markFresh(); });
    expect(result.current.error).toBeNull();
  });

  it("does not poll without a loader and stops on unmount", async () => {
    const load = vi.fn().mockResolvedValue(1);
    const { result, rerender, unmount } = renderHook(({ active }) => useStatusPoll<number, string>(active ? load : null, { intervalMs: 1_000, toError }), { initialProps: { active: false } });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(load).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);

    rerender({ active: true });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(load).toHaveBeenCalledTimes(1);
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
