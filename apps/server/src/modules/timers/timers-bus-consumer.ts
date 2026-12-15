import type { BusEvent } from "@stream-jams/core";
import type { EventBusConsumer } from "../events/event-bus.js";
import type { TimerEventService } from "./timer-event-service.js";

export interface TimersBusConsumerOptions {
  readonly events: Pick<TimerEventService, "handleEvent">;
  readonly onError: (error: unknown, event: BusEvent) => void | Promise<void>;
}

/** The Timers module's event bus consumer. */
export function createTimersBusConsumer(options: TimersBusConsumerOptions): EventBusConsumer {
  return {
    id: "timers",
    // Timer adjustments are not idempotent, so a partial failure must not be retried.
    maxAttempts: 1,
    async handle(event) {
      try {
        return await options.events.handleEvent(event) ? "admitted" : "no-match";
      } catch (error) {
        // error-provenance: allow expected -- timer failures are diagnosed independently of other consumers
        await options.onError(error, event);
        return "failed";
      }
    }
  };
}
