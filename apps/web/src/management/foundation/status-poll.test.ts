import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { maxStatusPollBackoffMs, startStatusPoll, type StatusPoll, type StatusPollOptions } from "./status-poll.js";

describe("startStatusPoll", () => {
  let visibility: "visible" | "hidden";
  let poll: StatusPoll | null;
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    poll = null;
  });
  afterEach(() => { poll?.stop(); vi.useRealTimers(); vi.restoreAllMocks(); });

  function start(load: () => Promise<number>, options: Partial<StatusPollOptions<number>> = {}) {
    const values: number[] = [];
    const errors: unknown[] = [];
    poll = startStatusPoll({ load, intervalMs: 1_000, onValue: (value) => values.push(value), onError: (cause) => errors.push(cause), ...options });
    return { values, errors };
  }
  function counter() { let next = 0; return vi.fn(() => Promise.resolve(++next)); }
  function deferred() {
    let resolve!: (value: number) => void;
    const promise = new Promise<number>((done) => { resolve = done; });
    return { promise, resolve };
  }
  const setVisibility = (next: "visible" | "hidden") => { visibility = next; document.dispatchEvent(new Event("visibilitychange")); };

  it("fetches at start, then once per interval after each response", async () => {
    const load = counter();
    const { values } = start(load);
    await vi.advanceTimersByTimeAsync(0);
    expect(values).toEqual([1]);
    await vi.advanceTimersByTimeAsync(999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(values).toEqual([1, 2, 3, 4]);
  });

  it("waits one interval before the first fetch when not immediate", async () => {
    const load = counter();
    const { values } = start(load, { immediate: false });
    await vi.advanceTimersByTimeAsync(999);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(values).toEqual([1]);
  });

  it("pauses while hidden and refreshes at once when visible again", async () => {
    const load = counter();
    const { values } = start(load);
    await vi.advanceTimersByTimeAsync(0);
    setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(1);
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(values).toEqual([1, 2]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(values).toEqual([1, 2, 3]);
  });

  it("waits for the document to become visible before the first fetch", async () => {
    visibility = "hidden";
    const load = counter();
    const { values } = start(load);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(load).not.toHaveBeenCalled();
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(values).toEqual([1]);
  });

  it("does not fetch on a tick that fires while hidden without a visibility event", async () => {
    const load = counter();
    start(load);
    await vi.advanceTimersByTimeAsync(0);
    visibility = "hidden";
    await vi.advanceTimersByTimeAsync(5_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("never overlaps requests and schedules the next tick after a slow response", async () => {
    const slow = deferred();
    const load = vi.fn().mockResolvedValueOnce(1).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(3);
    const { values } = start(load);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(2);
    slow.resolve(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(values).toEqual([1, 2, 3]);
  });

  it("skips ticks while the page says it cannot poll", async () => {
    let allowed = false;
    const load = counter();
    start(load, { immediate: false, canPoll: () => allowed });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(load).not.toHaveBeenCalled();
    allowed = true;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("holds the tab-return refresh while a page command runs, then resumes", async () => {
    let allowed = true;
    const load = counter();
    start(load, { canPoll: () => allowed });
    await vi.advanceTimersByTimeAsync(0);
    setVisibility("hidden");
    allowed = false;
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(1);
    allowed = true;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("skips ticks while status is settled but still refreshes on tab return", async () => {
    const load = counter();
    start(load, { needsPolling: () => false });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(load).toHaveBeenCalledTimes(1);
    setVisibility("hidden");
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("retries a failed refresh while status is settled, then settles again", async () => {
    const load = vi.fn<() => Promise<number>>()
      .mockResolvedValueOnce(1)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(2);
    start(load, { needsPolling: () => false });
    await vi.advanceTimersByTimeAsync(0);
    setVisibility("hidden");
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("discards an in-flight response after invalidate and keeps polling", async () => {
    const old = deferred();
    const load = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce(2);
    const { values } = start(load);
    poll?.invalidate();
    old.resolve(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(values).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(values).toEqual([2]);
  });

  it("refresh fetches at once without waiting behind a hung request and discards its late response", async () => {
    const hung = deferred();
    const load = vi.fn().mockReturnValueOnce(hung.promise).mockResolvedValueOnce(2).mockResolvedValue(3);
    const { values } = start(load);
    await poll!.refresh();
    expect(load).toHaveBeenCalledTimes(2);
    expect(values).toEqual([2]);
    hung.resolve(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(values).toEqual([2]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(values).toEqual([2, 3]);
  });

  it("doubles the delay after each failure up to the ceiling and resets after a success", async () => {
    let fail = true;
    const startedAt = Date.now();
    const callTimes: number[] = [];
    const load = vi.fn(() => { callTimes.push(Date.now() - startedAt); return fail ? Promise.reject(new Error("offline")) : Promise.resolve(1); });
    const { errors, values } = start(load, { intervalMs: 2_000 });
    await vi.advanceTimersByTimeAsync(44_000);
    expect(maxStatusPollBackoffMs).toBe(15_000);
    expect(callTimes).toEqual([0, 2_000, 6_000, 14_000, 29_000, 44_000]);
    expect(errors).toHaveLength(6);
    fail = false;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(values).toEqual([1]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(values).toEqual([1, 1]);
  });

  it("stops polling and ignores a late response after stop", async () => {
    const late = deferred();
    const load = vi.fn().mockReturnValueOnce(late.promise).mockResolvedValue(2);
    const { values } = start(load);
    poll?.stop();
    late.resolve(1);
    await vi.advanceTimersByTimeAsync(10_000);
    setVisibility("hidden");
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(1);
    expect(values).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
