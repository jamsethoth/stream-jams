import { canonicalEventForSelector } from "@stream-jams/core";
import type {
  AlertMatchLogRecord,
  AlertSourceEvent,
  BusEvent,
  EventBusHandleOutcome,
  ExternalAlertEvent,
  DiagnosticsLogRepository,
  EventLogRecord,
  PlaybackLogRecord,
  PlaybackQueueItem,
  PlaybackQueueSnapshot,
  ProcessingId
} from "@stream-jams/core";
import type { EventBusConsumer } from "../events/event-bus.js";
import type { PlaybackCoordinator, PlaybackEnqueueResult } from "../playback/playback-coordinator.js";

export interface AlertsBusConsumerIdGenerator {
  (kind: "event-log" | "alert-match-log" | "playback-log" | "processing"): string;
}

export interface AlertsBusConsumerOptions {
  readonly isAlertsEnabled?: () => Promise<boolean>;
  readonly playbackCoordinator: Pick<PlaybackCoordinator, "enqueueEvent">;
  readonly diagnosticsLogRepository: Pick<
    DiagnosticsLogRepository,
    "appendEventLog" | "appendAlertMatchLog" | "appendPlaybackLog"
  >;
  readonly generateId: AlertsBusConsumerIdGenerator;
  readonly manualAlertSink?: { handleEvent(event: Extract<BusEvent, { kind: "manual" }>): Promise<EventBusHandleOutcome> };
  readonly now?: (() => Date) | undefined;
}

/** The Alerts module's event bus consumer. */
export class AlertsBusConsumer implements EventBusConsumer {
  readonly id = "alerts";
  /** Playback dedupe accepts the event before a failure, so a retry could only report a duplicate. */
  readonly maxAttempts = 1;
  readonly #playbackCoordinator: Pick<PlaybackCoordinator, "enqueueEvent">;
  readonly #diagnosticsLogRepository: Pick<
    DiagnosticsLogRepository,
    "appendEventLog" | "appendAlertMatchLog" | "appendPlaybackLog"
  >;
  readonly #generateId: AlertsBusConsumerIdGenerator;
  readonly #manualAlertSink: AlertsBusConsumerOptions["manualAlertSink"];
  readonly #isAlertsEnabled: AlertsBusConsumerOptions["isAlertsEnabled"];
  readonly #now: () => Date;

  constructor(options: AlertsBusConsumerOptions) {
    this.#manualAlertSink = options.manualAlertSink;
    this.#isAlertsEnabled = options.isAlertsEnabled;
    this.#playbackCoordinator = options.playbackCoordinator;
    this.#diagnosticsLogRepository = options.diagnosticsLogRepository;
    this.#generateId = options.generateId;
    this.#now = options.now ?? (() => new Date());
  }

  async handle(busEvent: BusEvent): Promise<EventBusHandleOutcome> {
    if (this.#isAlertsEnabled !== undefined && !await this.#isAlertsEnabled()) return "no-match";
    if (busEvent.kind === "manual" && (busEvent.action.kind === "alert-draft-test" || busEvent.action.kind === "alert-saved-test")) {
      return this.#manualAlertSink?.handleEvent(busEvent) ?? "no-match";
    }
    const canonical = canonicalEventForSelector(busEvent);
    const events: AlertSourceEvent[] = [
      ...(canonical === null ? [] : [canonical]),
      ...createExternalAlertEvents(busEvent)
    ];
    let failure: { readonly error: unknown } | null = null;
    let admitted = false;
    for (const event of events) {
      try {
        admitted = await this.#deliverAlertEvent(event, busEvent.kind === "manual") || admitted;
      } catch (error) {
        // error-provenance: allow expected -- each admitted event is attempted before the first failure is reported
        failure ??= { error };
      }
    }
    if (failure !== null) throw failure.error;
    return admitted ? "admitted" : "no-match";
  }

  /** Resolves true when the event queued an alert. */
  async #deliverAlertEvent(event: AlertSourceEvent, manual = false): Promise<boolean> {
    const processingId = this.#generateId("processing") as ProcessingId;
    const correlationId = manual ? `event:manual:${event.id}` : createCorrelationId(event);
    if (!manual) await this.#appendEventLog(event, "received", correlationId, processingId, null);

    try {
      const result = await this.#playbackCoordinator.enqueueEvent(event, manual ? "manual" : event.ingestProvider);
      await this.#appendPlaybackRecords(event, result, correlationId, processingId);
      if (!manual) await this.#appendEventLog(event, "processed", correlationId, processingId, null);
      return result.status === "queued";
    } catch (error) {
      if (!manual) await this.#appendEventLog(
        event,
        "failed",
        correlationId,
        processingId,
        error instanceof Error ? error.message : "Event pipeline failed"
      );
      throw error;
    }
  }

  async #appendPlaybackRecords(
    event: AlertSourceEvent,
    result: PlaybackEnqueueResult,
    correlationId: string,
    processingId: ProcessingId
  ): Promise<void> {
    if (result.status !== "queued") {
      return;
    }

    const queueItem = findQueueItemForEvent(result.snapshot, event.id);
    if (queueItem === null) {
      return;
    }

    const loggedMatches = new Set<string>();
    for (const alert of queueItem.alerts) {
      const matchKey = `${alert.ruleId}:${alert.variantId}`;
      if (loggedMatches.has(matchKey)) {
        continue;
      }

      loggedMatches.add(matchKey);
      await this.#diagnosticsLogRepository.appendAlertMatchLog({
        id: this.#generateId("alert-match-log"),
        sourceEventId: event.id,
        ruleId: alert.ruleId,
        variantId: alert.variantId,
        matchedAt: this.#now().toISOString(),
        correlationId,
        processingId
      } satisfies AlertMatchLogRecord);
    }

    await this.#diagnosticsLogRepository.appendPlaybackLog({
      id: this.#generateId("playback-log"),
      queueItemId: queueItem.id,
      sourceEventId: event.id,
      alertIds: queueItem.alerts.map((alert) => alert.id),
      status: "queued",
      occurredAt: this.#now().toISOString(),
      correlationId,
      processingId,
      message: null
    } satisfies PlaybackLogRecord);
  }

  async #appendEventLog(
    event: AlertSourceEvent,
    status: EventLogRecord["status"],
    correlationId: string,
    processingId: ProcessingId,
    errorMessage: string | null
  ): Promise<void> {
    await this.#diagnosticsLogRepository.appendEventLog({
      id: this.#generateId("event-log"),
      event,
      receivedAt: this.#now().toISOString(),
      status,
      correlationId,
      processingId,
      errorMessage
    });
  }
}

function findQueueItemForEvent(snapshot: PlaybackQueueSnapshot, eventId: string): PlaybackQueueItem | null {
  const candidates = [
    ...(snapshot.current === null ? [] : [snapshot.current]),
    ...snapshot.queued,
    ...snapshot.recent
  ];
  return candidates.find((item) => item.sourceEvent.id === eventId) ?? null;
}

function createCorrelationId(event: AlertSourceEvent): string {
  return `event:${event.providerId}:${event.id}`;
}

/**
 * Each exact Streamer.bot identity on the bus event becomes an alert-only event carrying only the
 * sanitized summary and user name, so payload fields never reach alert matching or templates.
 */
function createExternalAlertEvents(busEvent: BusEvent): readonly ExternalAlertEvent[] {
  if (busEvent.kind === "manual" && busEvent.action.kind === "simulate-external") {
    return [{ id: busEvent.eventId, type: "external_event", providerId: "streamerbot", ingestProvider: "streamerbot",
      occurredAt: busEvent.receivedAt, actor: { id: null, displayName: "Manual" }, message: null, metadata: {}, amount: null,
      identity: busEvent.action.identity, summary: `Manual ${busEvent.action.identity.sourceKey} ${busEvent.action.identity.eventType}`.slice(0, 256), userName: "" }];
  }
  return busEvent.effectTriggers.flatMap((trigger) => {
    if (trigger.kind !== "streamerbot-event") return [];
    const userName = trigger.userName ?? "";
    return [{
      id: `external:${trigger.eventId}`,
      type: "external_event" as const,
      providerId: "streamerbot" as const,
      ingestProvider: "streamerbot" as const,
      occurredAt: trigger.occurredAt,
      actor: { id: null, displayName: userName === "" ? "Streamer.bot" : userName },
      message: null,
      metadata: {},
      amount: null,
      identity: { providerKind: "streamerbot" as const, sourceKey: trigger.sourceKey, eventType: trigger.eventType },
      summary: trigger.summary,
      userName
    }];
  });
}
