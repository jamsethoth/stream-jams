import type { EventSourceWarnings } from "@stream-jams/core";

/** One intake outcome as an event source counts it. */
export type EventIntakeOutcome =
  | { readonly status: "accepted" | "duplicate" }
  | { readonly status: "rejected"; readonly referenceId: string | null };

/**
 * Counts one event source's intake outcomes since Stream Jams last connected or disconnected it. An event that
 * arrived before then belongs to the old connection, so its outcome is ignored.
 */
export class EventIntakeTracker {
  readonly #now: () => Date;
  #acceptedCount = 0;
  #duplicateCount = 0;
  #rejectedCount = 0;
  #lastRejection: { readonly at: string; readonly referenceId: string | null } | null = null;
  #connection = 0;

  constructor(now: () => Date) {
    this.#now = now;
  }

  /** Call when Stream Jams connects or disconnects the source. */
  reset(): void {
    this.#acceptedCount = 0;
    this.#duplicateCount = 0;
    this.#rejectedCount = 0;
    this.#lastRejection = null;
    this.#connection += 1;
  }

  /**
   * Call as an event arrives. The returned function records that event's outcome and returns whether it counted,
   * which it does unless the source was connected or disconnected in between.
   */
  begin(): (outcome: EventIntakeOutcome) => boolean {
    const connection = this.#connection;
    return (outcome) => {
      if (connection !== this.#connection) return false;
      if (outcome.status === "rejected") {
        this.#rejectedCount += 1;
        this.#lastRejection = { at: this.#now().toISOString(), referenceId: outcome.referenceId };
      } else if (outcome.status === "accepted") this.#acceptedCount += 1;
      else this.#duplicateCount += 1;
      return true;
    };
  }

  counts(): { readonly acceptedCount: number; readonly duplicateCount: number; readonly rejectedCount: number } {
    return { acceptedCount: this.#acceptedCount, duplicateCount: this.#duplicateCount, rejectedCount: this.#rejectedCount };
  }

  warnings(missingEventTypes: readonly string[] = []): EventSourceWarnings {
    return {
      rejectedEventCount: this.#rejectedCount,
      lastRejectedAt: this.#lastRejection?.at ?? null,
      lastRejectionReferenceId: this.#lastRejection?.referenceId ?? null,
      missingEventTypes: [...missingEventTypes]
    };
  }
}
