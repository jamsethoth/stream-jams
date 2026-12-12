/** Connection state an event source reports. Rejected or missing events never change it; see `getWarnings`. */
export type EventSourceState = "idle" | "connecting" | "connected" | "reconnecting" | "degraded" | "error";

export interface EventSourceStatus {
  readonly state: EventSourceState;
  readonly lastErrorAt: string | null;
  readonly message: string | null;
  readonly referenceId: string | null;
  /** Registration currently connected, when the source tracks it; diagnostics fall back to the source kind. */
  readonly activeProviderId?: string | null | undefined;
}

/** Problems that do not stop the connection. Counts start again whenever Stream Jams connects or disconnects the source. */
export interface EventSourceWarnings {
  readonly rejectedEventCount: number;
  readonly lastRejectedAt: string | null;
  readonly lastRejectionReferenceId: string | null;
  /** Events Stream Jams subscribes to that the provider does not offer. */
  readonly missingEventTypes: readonly string[];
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
  getWarnings(): EventSourceWarnings;
}
