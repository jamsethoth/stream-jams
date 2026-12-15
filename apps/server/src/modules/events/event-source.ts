import type { EventSourceWarnings } from "@stream-jams/core";
import type { EventIntakeService } from "./event-intake-service.js";

export type { EventSourceWarnings } from "@stream-jams/core";

/** Connection state an event source reports. Rejected or missing events never change it; see `getWarnings`. */
export type EventSourceState = "idle" | "connecting" | "connected" | "reconnecting" | "degraded" | "error";

/** Why an event source is in error, when management shows a specific next step for it. */
export type EventSourceStatusReason = "authorization-update-required";

export interface EventSourceStatus {
  readonly state: EventSourceState;
  readonly lastErrorAt: string | null;
  readonly message: string | null;
  readonly referenceId: string | null;
  /** Set only while the error has a reason management recognizes. */
  readonly reason?: EventSourceStatusReason | undefined;
  /** Registration currently connected, when the source tracks it; diagnostics fall back to the source kind. */
  readonly activeProviderId?: string | null | undefined;
}

/** Event intake as an event source reaches it. */
export interface EventSourceIntake {
  /** Runs `work` against event intake; throws without running it while maintenance holds intake. */
  run<T>(work: (intake: Pick<EventIntakeService, "ingestNormalizedEvent" | "ingestEffectTriggers" | "reject">) => Promise<T>): Promise<T>;
}

/**
 * A provider connection that delivers stream events to event intake. Each kind keeps its own active registration
 * connected; one source starting, stopping or failing never starts or stops another.
 */
export interface EventSource {
  readonly kind: "twitch" | "streamerbot";
  /** Name shown for this source in Diagnostics. */
  readonly diagnosticsLabel: string;
  /** Connects to the active registration of this kind, or disconnects when there is none. */
  syncActiveRegistration(): Promise<unknown>;
  disconnect(): void;
  getStatus(): EventSourceStatus;
  /** Problems that do not stop the connection. Counts start again whenever Stream Jams connects or disconnects the source. */
  getWarnings(): EventSourceWarnings;
}
