import { onceAsync } from "./once-async.js";

type Cleanup = () => void | Promise<void>;

export interface RuntimeLifecycle {
  readonly closing: boolean;
  /** Cleanups run newest first, before tracked work drains. */
  onClose(cleanup: Cleanup): void;
  /** Runs background work that `close` waits for. Work requested while closing is dropped. */
  track(work: () => Promise<void>, reportFailure: (error: unknown) => Promise<void>): Promise<void>;
  /** Runs every cleanup even if some fail, drains tracked work, then closes storage. */
  close(): Promise<void>;
}

/** Owns the runtime's teardown order, so no tracked work is left using storage after it closes. */
export function createRuntimeLifecycle(closeStorage: Cleanup): RuntimeLifecycle {
  const tracked = new Set<Promise<void>>();
  const cleanups: Cleanup[] = [closeStorage, async () => { await Promise.allSettled([...tracked]); }];
  let closing = false;

  async function run(work: () => Promise<void>, reportFailure: (error: unknown) => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      await reportFailure(error);
      throw error;
    }
  }

  return {
    get closing() { return closing; },
    onClose(cleanup) { cleanups.push(cleanup); },
    track(work, reportFailure) {
      if (closing) return Promise.resolve();
      const pending = run(work, reportFailure).finally(() => tracked.delete(pending));
      tracked.add(pending);
      return pending;
    },
    close: onceAsync(async () => {
      closing = true;
      const errors: unknown[] = [];
      for (const cleanup of cleanups.reverse()) {
        try { await cleanup(); } catch (error) { errors.push(error); }
      }
      if (errors.length > 0) throw new AggregateError(errors, "Local runtime cleanup failed");
    })
  };
}
