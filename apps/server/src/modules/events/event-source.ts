/** Connection state an event source reports; `degraded` is the interim intake state until it moves out of live status. */
export type EventSourceState = "idle" | "connecting" | "connected" | "reconnecting" | "degraded" | "error";

export interface EventSourceStatus {
  readonly state: EventSourceState;
  readonly lastErrorAt: string | null;
  readonly message: string | null;
  readonly referenceId: string | null;
  /** Registration currently connected, when the source tracks it; diagnostics fall back to the source kind. */
  readonly activeProviderId?: string | null | undefined;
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
}
