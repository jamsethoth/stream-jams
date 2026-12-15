import { describe, expect, it, vi } from "vitest";
import { createRuntimeLifecycle } from "./runtime-lifecycle.js";

const unexpectedFailure = async (error: unknown) => { throw error; };

describe("runtime lifecycle", () => {
  it("runs cleanups newest first, then drains tracked work, then closes storage", async () => {
    const order: string[] = [];
    const lifecycle = createRuntimeLifecycle(() => { order.push("storage"); });
    lifecycle.onClose(() => { order.push("first cleanup"); });
    lifecycle.onClose(async () => { order.push("second cleanup"); });
    let finishWork!: () => void;
    void lifecycle.track(async () => {
      await new Promise<void>(resolve => { finishWork = resolve; });
      order.push("tracked work");
    }, unexpectedFailure);

    const closing = lifecycle.close();
    await vi.waitFor(() => expect(order).toEqual(["second cleanup", "first cleanup"]));
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(order).toEqual(["second cleanup", "first cleanup"]);

    finishWork();
    await closing;
    expect(order).toEqual(["second cleanup", "first cleanup", "tracked work", "storage"]);
  });

  it("drops work requested once closing starts, including from a cleanup or a draining task", async () => {
    const lifecycle = createRuntimeLifecycle(() => {});
    const late = vi.fn(async () => {});
    let finishWork!: () => void;
    void lifecycle.track(async () => {
      await new Promise<void>(resolve => { finishWork = resolve; });
      await lifecycle.track(late, unexpectedFailure);
    }, unexpectedFailure);
    lifecycle.onClose(async () => {
      expect(lifecycle.closing).toBe(true);
      await lifecycle.track(late, unexpectedFailure);
      finishWork();
    });

    expect(lifecycle.closing).toBe(false);
    await lifecycle.close();
    await expect(lifecycle.track(late, unexpectedFailure)).resolves.toBeUndefined();
    expect(late).not.toHaveBeenCalled();
  });

  it("waits for a failure report before closing storage and rejects with the original error", async () => {
    const order: string[] = [];
    const failure = new Error("background failed");
    const lifecycle = createRuntimeLifecycle(() => { order.push("storage"); });
    const report = vi.fn(async () => {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      order.push("reported");
    });

    const tracked = lifecycle.track(async () => { throw failure; }, report);
    const rejected = expect(tracked).rejects.toBe(failure);
    await lifecycle.close();
    await rejected;

    expect(report).toHaveBeenCalledExactlyOnceWith(failure);
    expect(order).toEqual(["reported", "storage"]);
  });

  it("finishes every cleanup when some fail and shares one close across callers", async () => {
    const closeStorage = vi.fn();
    const cleanupFailure = new Error("cleanup failed");
    const lifecycle = createRuntimeLifecycle(closeStorage);
    const healthy = vi.fn();
    lifecycle.onClose(healthy);
    lifecycle.onClose(() => { throw cleanupFailure; });

    const first = lifecycle.close();
    expect(lifecycle.close()).toBe(first);
    await expect(first).rejects.toMatchObject({ message: "Local runtime cleanup failed", errors: [cleanupFailure] });
    expect(healthy).toHaveBeenCalledOnce();
    expect(closeStorage).toHaveBeenCalledOnce();
  });
});
