import type { BusEvent } from "@stream-jams/core";
import type { EventBusConsumer } from "../events/event-bus.js";
import type { EffectAdmissionResult } from "./effect-admission-service.js";
import type { EffectPlaybackCoordinator } from "./effect-playback-coordinator.js";

export interface ScreenEffectsBusConsumerOptions {
  readonly admit: (event: BusEvent) => Promise<EffectAdmissionResult>;
  readonly playback: Pick<EffectPlaybackCoordinator, "startNext">;
  readonly onError: (error: Error, event: BusEvent) => void | Promise<void>;
}

/** The Screen Effects module's event bus consumer. */
export function createScreenEffectsBusConsumer(options: ScreenEffectsBusConsumerOptions): EventBusConsumer {
  return {
    id: "screen-effects",
    // Failures are diagnosed inside the consumer and never reach the bus.
    maxAttempts: 1,
    async handle(event) {
      try {
        const result = await options.admit(event);
        await options.playback.startNext();
        return result.outcomes.some((outcome) => outcome.status === "queued") ? "admitted" : "no-match";
      } catch (error) {
        try {
          await options.onError(
            error instanceof Error ? error : new Error("Screen Effects trigger handling failed", { cause: error }),
            event
          );
        }
        // error-provenance: allow cleanup -- the production diagnostic logger has its own emergency sink, and the bus still records this failure
        catch {
          // The outcome below is the remaining report.
        }
        return "failed";
      }
    }
  };
}
