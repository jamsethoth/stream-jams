import {
  providerSetupInputSchema,
  type EffectTrigger,
  type ExternalEventIdentity,
  type NormalizedStreamEvent,
  type SecretStore,
  type StreamerBotSubscriptionSelection
} from "@stream-jams/core";
import type { EventIntakeResult } from "../events/event-intake-service.js";
import type { EventSource, EventSourceWarnings } from "../events/event-source.js";
import type {
  ProviderRegistrationRecord,
  SqliteProviderRegistrationRepository
} from "../providers/sqlite-provider-registration-repository.js";
import type {
  StreamerBotClientStatus,
  StreamerBotConnectionInput,
  StreamerBotConnectionState,
  StreamerBotEventEnvelope,
  StreamerBotInvalidEvent
} from "./streamerbot-client.js";
import { createStreamerBotEffectTriggers } from "../screen-effects/effect-trigger-adapter.js";
import {
  normalizeStreamerBotEvent,
  StreamerBotEventNormalizationError
} from "./streamerbot-event-normalizer.js";

const supportedTwitchEventTypes = [
  "Follow", "Sub", "ReSub", "Cheer", "Raid", "RewardRedemption",
  "GiftSub", "GiftBomb",
  "HypeTrainStart", "HypeTrainUpdate", "HypeTrainEnd",
  "PollCreated", "PollUpdated", "PollCompleted", "PollArchived", "PollTerminated",
  "PredictionCreated", "PredictionUpdated", "PredictionLocked", "PredictionCompleted", "PredictionCanceled",
  "StreamOnline", "StreamOffline"
] as const;

export interface StreamerBotEventSourceClient {
  connect(input: StreamerBotConnectionInput): void;
  disconnect(): void;
  getStatus(): StreamerBotClientStatus;
  getEvents(): Promise<Record<string, readonly string[]>>;
  subscribe(selections: readonly StreamerBotSubscriptionSelection[]): Promise<void>;
  unsubscribe(selections: readonly StreamerBotSubscriptionSelection[]): Promise<void>;
}

export interface StreamerBotEventSourceDiagnostic {
  readonly level: "info" | "warn" | "error";
  readonly message: string;
  readonly referenceId: string;
  readonly source?: string | undefined;
  readonly type?: string | undefined;
  readonly exception?: unknown;
}

export interface StreamerBotEventSourceStatus {
  readonly state: StreamerBotConnectionState;
  readonly connectionState: StreamerBotConnectionState;
  readonly activeProviderId: string | null;
  readonly connectedAt: string | null;
  readonly lastMessageAt: string | null;
  readonly lastErrorAt: string | null;
  readonly subscriptionSourceKeys: readonly string[];
  readonly subscribedEventTypes: readonly string[];
  readonly missingEventTypes: readonly string[];
  readonly message: string | null;
  readonly referenceId: string | null;
}

export interface StreamerBotEventSourceOptions {
  readonly repository: Pick<SqliteProviderRegistrationRepository, "findActiveByKind">;
  readonly secretStore: Pick<SecretStore, "getSecret">;
  readonly createClient: (
    onEvent: (envelope: StreamerBotEventEnvelope) => void | Promise<void>,
    onInvalidEvent: (event: StreamerBotInvalidEvent) => void | Promise<void>
  ) => StreamerBotEventSourceClient;
  readonly intake: {
    ingestNormalizedEvent(
      event: NormalizedStreamEvent,
      effectTriggers?: readonly EffectTrigger[]
    ): Promise<EventIntakeResult>;
    ingestEffectTriggers(
      eventId: string,
      triggers: readonly EffectTrigger[],
      payload?: unknown
    ): Promise<
      | { readonly status: "accepted"; readonly eventId: string }
      | { readonly status: "duplicate"; readonly messageId: string }
      | { readonly status: "rejected"; readonly message: string; readonly referenceId: string }
    >;
  };
  readonly generateReferenceId: () => string;
  /**
   * External identities that bus consumers registered for. Each is subscribed when Streamer.bot advertises it
   * (source keys match case-insensitively) and published with its payload, whatever the configured subscriptions.
   */
  readonly consumerExternalEvents?: readonly ExternalEventIdentity[] | undefined;
  readonly onDiagnostic?: ((entry: StreamerBotEventSourceDiagnostic) => void | Promise<void>) | undefined;
  readonly now?: (() => Date) | undefined;
  readonly sleep?: ((delayMs: number) => Promise<void>) | undefined;
  readonly connectionTimeoutMs?: number | undefined;
  readonly pollIntervalMs?: number | undefined;
}

interface RuntimeIssue {
  readonly state: "degraded" | "error";
  readonly message: string;
  readonly occurredAt: string;
  readonly referenceId: string;
}

export class StreamerBotEventSourceUnavailableError extends Error {
  readonly code = "STREAMERBOT_RUNTIME_UNAVAILABLE";

  constructor() {
    super("The active Streamer.bot connection is unavailable");
    this.name = "StreamerBotRuntimeUnavailableError";
  }
}

export class StreamerBotEventSource implements EventSource {
  readonly kind = "streamerbot";
  readonly diagnosticsLabel = "Streamer.bot event intake";
  readonly #repository: StreamerBotEventSourceOptions["repository"];
  readonly #secretStore: StreamerBotEventSourceOptions["secretStore"];
  readonly #client: StreamerBotEventSourceClient;
  readonly #intake: StreamerBotEventSourceOptions["intake"];
  readonly #generateReferenceId: () => string;
  readonly #consumerExternalEvents: readonly ExternalEventIdentity[];
  readonly #onDiagnostic: NonNullable<StreamerBotEventSourceOptions["onDiagnostic"]>;
  readonly #now: () => Date;
  readonly #sleep: (delayMs: number) => Promise<void>;
  readonly #connectionTimeoutMs: number;
  readonly #pollIntervalMs: number;
  #activeProviderId: string | null = null;
  #subscribedEventTypes: readonly string[] = [];
  #missingEventTypes: readonly string[] = [];
  #issue: RuntimeIssue | null = null;
  #rejectedCount = 0;
  #lastRejection: { readonly at: string; readonly referenceId: string } | null = null;
  #connectionGeneration = 0;
  #externalSubscriptions: readonly StreamerBotSubscriptionSelection[] = [];
  #twitchBroadcasterId: string | null = null;
  #requiredSubscriptions: readonly StreamerBotSubscriptionSelection[] = [];
  #consumerSubscriptions: readonly StreamerBotSubscriptionSelection[] = [];
  #forwardTwitchEvents = true;

  constructor(options: StreamerBotEventSourceOptions) {
    this.#repository = options.repository;
    this.#secretStore = options.secretStore;
    this.#intake = options.intake;
    this.#generateReferenceId = options.generateReferenceId;
    this.#consumerExternalEvents = options.consumerExternalEvents ?? [];
    this.#onDiagnostic = options.onDiagnostic ?? (() => {});
    this.#now = options.now ?? (() => new Date());
    this.#sleep = options.sleep ?? ((delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs)));
    this.#connectionTimeoutMs = options.connectionTimeoutMs ?? 5_000;
    this.#pollIntervalMs = options.pollIntervalMs ?? 25;
    this.#client = options.createClient(
      (envelope) => this.#handleEvent(envelope),
      (event) => this.#handleInvalidEvent(event)
    );
  }

  async syncActiveRegistration(): Promise<StreamerBotEventSourceStatus> {
    const active = await this.#repository.findActiveByKind("streamerbot");
    if (active === null) {
      this.disconnect();
      return this.getStatus();
    }

    const clientState = this.#client.getStatus().state;
    if (
      this.#activeProviderId === active.provider.id &&
      this.#forwardTwitchEvents === (active.configuration.forwardTwitchEvents !== false) &&
      clientState !== "idle" &&
      clientState !== "error"
    ) {
      return this.getStatus();
    }

    // A live connection for another registration or forwarding choice is closed before reconnecting.
    if (clientState !== "idle" && clientState !== "error") this.#client.disconnect();
    this.#activeProviderId = active.provider.id;
    this.#subscribedEventTypes = [];
    this.#missingEventTypes = [];
    this.#issue = null;
    this.#resetIntake();
    this.#externalSubscriptions = [];
    this.#twitchBroadcasterId = null;
    this.#requiredSubscriptions = [];
    this.#consumerSubscriptions = [];

    const connection = await this.#connectionInput(active);
    if (connection === null) return this.getStatus();

    try {
      this.#client.connect(connection);
      await this.#waitForConnection();
      await this.#subscribeSupportedEvents();
    } catch (error) {
      const clientFailure = this.#client.getStatus();
      this.#client.disconnect();
      if (clientFailure.referenceId !== null && clientFailure.message !== null) {
        this.#adoptIssue(
          "error",
          clientFailure.message,
          clientFailure.referenceId,
          clientFailure.lastErrorAt ?? this.#now().toISOString()
        );
      } else {
        await this.#recordIssue(
          "error",
          safeRuntimeFailure(error),
          "error"
        );
      }
    }
    return this.getStatus();
  }

  disconnect(): void {
    if (this.#client.getStatus().state !== "idle") {
      this.#client.disconnect();
    }
    this.#activeProviderId = null;
    this.#subscribedEventTypes = [];
    this.#missingEventTypes = [];
    this.#issue = null;
    this.#resetIntake();
    this.#externalSubscriptions = [];
    this.#twitchBroadcasterId = null;
    this.#requiredSubscriptions = [];
    this.#consumerSubscriptions = [];
  }

  getStatus(): StreamerBotEventSourceStatus {
    const client = this.#client.getStatus();
    const clientHasActiveIssue = client.referenceId !== null;
    const runtimeIssue = this.#issue;
    return {
      state: clientHasActiveIssue ? client.state : runtimeIssue?.state ?? client.state,
      connectionState: client.state,
      activeProviderId: this.#activeProviderId,
      connectedAt: client.connectedAt,
      lastMessageAt: client.lastMessageAt,
      lastErrorAt: clientHasActiveIssue ? client.lastErrorAt : runtimeIssue?.occurredAt ?? client.lastErrorAt,
      subscriptionSourceKeys: client.subscriptionSourceKeys,
      subscribedEventTypes: this.#subscribedEventTypes,
      missingEventTypes: this.#missingEventTypes,
      message: clientHasActiveIssue ? client.message : runtimeIssue?.message ?? client.message,
      referenceId: clientHasActiveIssue ? client.referenceId : runtimeIssue?.referenceId ?? null
    };
  }

  async getCatalog(providerId: string): Promise<Record<string, readonly string[]>> {
    this.#assertActiveProvider(providerId);
    return cloneCatalog(await this.#client.getEvents());
  }

  async replaceExternalSubscriptions(
    providerId: string,
    next: readonly StreamerBotSubscriptionSelection[],
    broadcasterId: string | null
  ): Promise<{ rollback(): Promise<void> }> {
    this.#assertActiveProvider(providerId);
    const previous = this.#externalSubscriptions.map(cloneSelection);
    const previousBroadcasterId = this.#twitchBroadcasterId;
    await this.#applyExternalSubscriptions(next, true);
    this.#twitchBroadcasterId = broadcasterId;
    let rolledBack = false;
    return {
      rollback: async () => {
        if (rolledBack) return;
        this.#assertActiveProvider(providerId);
        this.#twitchBroadcasterId = previousBroadcasterId;
        await this.#applyExternalSubscriptions(previous, false);
        rolledBack = true;
      }
    };
  }

  async #applyExternalSubscriptions(
    next: readonly StreamerBotSubscriptionSelection[],
    validateAvailability: boolean
  ): Promise<void> {
    if (validateAvailability) {
      const catalog = await this.#client.getEvents();
      const unavailable = next.some((selection) => {
        const advertised = catalog[selection.sourceKey];
        return advertised === undefined || selection.eventTypes.some((eventType) => !advertised.includes(eventType));
      });
      if (unavailable) {
        throw new Error("One or more selected Streamer.bot events are no longer advertised");
      }
    }

    const before = mergeSubscriptionSelections(this.#requiredSubscriptions, this.#externalSubscriptions);
    const after = mergeSubscriptionSelections(this.#requiredSubscriptions, next);
    const additions = subtractSubscriptionSelections(after, before);
    const removals = subtractSubscriptionSelections(before, after);
    if (additions.length > 0) await this.#client.subscribe(additions);
    try {
      if (removals.length > 0) await this.#client.unsubscribe(removals);
    } catch (error) {
      if (additions.length > 0) {
        try { await this.#client.unsubscribe(additions); }
        // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
        catch { /* keep the original transport failure */ }
      }
      throw error;
    }
    this.#externalSubscriptions = next.map(cloneSelection);
  }

  #assertActiveProvider(providerId: string): void {
    if (this.#activeProviderId !== providerId || this.#client.getStatus().state !== "connected") {
      throw new StreamerBotEventSourceUnavailableError();
    }
  }

  async #connectionInput(record: ProviderRegistrationRecord): Promise<StreamerBotConnectionInput | null> {
    const parsed = providerSetupInputSchema.safeParse({
      kind: "streamerbot",
      name: record.provider.name,
      configuration: record.configuration
    });
    if (!parsed.success || parsed.data.kind !== "streamerbot") {
      await this.#recordIssue("error", "Streamer.bot connection settings must be replaced with a loopback host and path-only endpoint", "error");
      return null;
    }

    this.#externalSubscriptions = parsed.data.configuration.externalSubscriptions;
    this.#twitchBroadcasterId = parsed.data.configuration.twitchBroadcasterId;
    this.#forwardTwitchEvents = parsed.data.configuration.forwardTwitchEvents;
    const connection = {
      protocol: parsed.data.configuration.protocol,
      host: parsed.data.configuration.host,
      port: parsed.data.configuration.port,
      endpoint: parsed.data.configuration.endpoint,
      allowUnauthenticatedLocalConnection: parsed.data.configuration.allowUnauthenticatedLocalConnection
    } satisfies StreamerBotConnectionInput;

    if (record.secretRef === null) {
      if (!parsed.data.configuration.allowUnauthenticatedLocalConnection) {
        await this.#recordIssue("error", "Streamer.bot requires a password or explicit consent for an unauthenticated local connection. Replace its connection settings.", "error");
        return null;
      }
      return connection;
    }

    let password: string | null;
    try {
      password = await this.#secretStore.getSecret(record.secretRef);
    } catch (error) {
      await this.#recordIssue("error", "Streamer.bot password could not be read from the secret store", "error", undefined, error);
      return null;
    }
    if (password === null) {
      await this.#recordIssue("error", "Streamer.bot password is unavailable", "error");
      return null;
    }
    return { ...connection, password };
  }

  async #waitForConnection(): Promise<void> {
    const attempts = Math.max(1, Math.ceil(this.#connectionTimeoutMs / this.#pollIntervalMs));
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const status = this.#client.getStatus();
      if (status.state === "connected") return;
      if (status.state === "error" || status.state === "degraded") {
        throw new Error(status.message ?? "Streamer.bot connection failed");
      }
      await this.#sleep(this.#pollIntervalMs);
    }
    throw new Error("Streamer.bot connection timed out");
  }

  async #subscribeSupportedEvents(): Promise<void> {
    const available = await this.#client.getEvents();
    const { subscribed, missing, required } = this.#forwardTwitchEvents
      ? requiredTwitchSubscriptions(available)
      : { subscribed: [], missing: [], required: [] };

    this.#consumerSubscriptions = this.#consumerExternalEvents.flatMap((identity) => {
      const sourceKey = Object.keys(available).find((key) => key.toLowerCase() === identity.sourceKey.toLowerCase());
      return sourceKey !== undefined && available[sourceKey]?.includes(identity.eventType) === true
        ? [{ sourceKey, eventTypes: [identity.eventType] }]
        : [];
    });
    this.#requiredSubscriptions = mergeSubscriptionSelections(required, this.#consumerSubscriptions);
    const configured = this.#externalSubscriptions.filter((selection) => {
        const advertised = available[selection.sourceKey];
        return advertised !== undefined && selection.eventTypes.every((eventType) => advertised.includes(eventType));
      });
    const selections = mergeSubscriptionSelections(this.#requiredSubscriptions, configured);
    await this.#client.subscribe(selections);
    this.#externalSubscriptions = configured.map(cloneSelection);
    this.#subscribedEventTypes = subscribed;
    this.#missingEventTypes = missing;
    // Missing events are a warning (see getWarnings), not a problem with the connection.
    if (missing.length > 0) {
      await this.#emitDiagnostic({
        level: "warn",
        message: `Streamer.bot is missing supported Twitch events: ${missing.join(", ")}`,
        referenceId: this.#generateReferenceId()
      });
    }
  }

  async #handleEvent(envelope: StreamerBotEventEnvelope): Promise<void> {
    // An event still in intake when Stream Jams connects or disconnects the source must not count toward the new connection.
    const connection = this.#connectionGeneration;
    const current = () => connection === this.#connectionGeneration;
    try {
      // With forwarding off, Twitch envelopes reach the bus only through configured external subscriptions.
      const result = !this.#forwardTwitchEvents && envelope.event.source.toLowerCase() === "twitch"
        ? { status: "unsupported" as const, source: envelope.event.source, type: envelope.event.type }
        : normalizeStreamerBotEvent(envelope);
      const normalizedEvent = result.status === "normalized" ? result.event : null;
      const effectTriggers = createStreamerBotEffectTriggers(envelope, normalizedEvent, {
        providerId: this.#activeProviderId ?? "streamerbot",
        twitchBroadcasterId: this.#twitchBroadcasterId,
        externalSubscriptions: mergeSubscriptionSelections(this.#consumerSubscriptions, this.#externalSubscriptions)
      });
      if (result.status === "unsupported" && effectTriggers.length === 0) {
        await this.#emitDiagnostic({
          level: "info",
          message: "Unsupported Streamer.bot event was ignored",
          referenceId: this.#generateReferenceId(),
          source: result.source,
          type: result.type
        });
        return;
      }

      const ingestion = result.status === "normalized"
        ? await this.#intake.ingestNormalizedEvent(result.event, effectTriggers)
        : await this.#intake.ingestEffectTriggers(effectTriggers[0]?.eventId ?? "", effectTriggers, envelope.data);
      if (ingestion.status === "rejected" && current()) this.#recordRejection(ingestion.referenceId);
    } catch (error) {
      const message = error instanceof StreamerBotEventNormalizationError
        ? error.message
        : "Streamer.bot event ingestion failed";
      const referenceId = this.#generateReferenceId();
      if (current()) this.#recordRejection(referenceId);
      await this.#emitDiagnostic({
        level: "error",
        message,
        referenceId,
        source: envelope.event.source,
        type: envelope.event.type,
        exception: error
      });
    }
  }

  async #handleInvalidEvent(event: StreamerBotInvalidEvent): Promise<void> {
    const referenceId = this.#generateReferenceId();
    this.#recordRejection(referenceId);
    await this.#emitDiagnostic({
      level: "error",
      message: "Streamer.bot event envelope was invalid",
      referenceId,
      ...(event.source === null ? {} : { source: event.source }),
      ...(event.type === null ? {} : { type: event.type })
    });
  }

  getWarnings(): EventSourceWarnings {
    return {
      rejectedEventCount: this.#rejectedCount,
      lastRejectedAt: this.#lastRejection?.at ?? null,
      lastRejectionReferenceId: this.#lastRejection?.referenceId ?? null,
      missingEventTypes: this.#missingEventTypes
    };
  }

  #recordRejection(referenceId: string): void {
    this.#rejectedCount += 1;
    this.#lastRejection = { at: this.#now().toISOString(), referenceId };
  }

  #resetIntake(): void {
    this.#rejectedCount = 0;
    this.#lastRejection = null;
    this.#connectionGeneration += 1;
  }

  async #recordIssue(
    state: RuntimeIssue["state"],
    message: string,
    level: StreamerBotEventSourceDiagnostic["level"],
    envelope?: StreamerBotEventEnvelope,
    exception?: unknown
  ): Promise<void> {
    const referenceId = this.#generateReferenceId();
    this.#issue = {
      state,
      message,
      occurredAt: this.#now().toISOString(),
      referenceId
    };
    await this.#emitDiagnostic({
      level,
      message,
      referenceId,
      ...(envelope === undefined ? {} : { source: envelope.event.source, type: envelope.event.type }),
      ...(exception === undefined ? {} : { exception })
    });
  }

  #adoptIssue(
    state: RuntimeIssue["state"],
    message: string,
    referenceId: string,
    occurredAt = this.#now().toISOString()
  ): void {
    this.#issue = this.#createIssue(state, message, referenceId, occurredAt);
  }

  #createIssue(
    state: RuntimeIssue["state"],
    message: string,
    referenceId: string,
    occurredAt = this.#now().toISOString()
  ): RuntimeIssue {
    return { state, message, occurredAt, referenceId };
  }

  async #emitDiagnostic(entry: StreamerBotEventSourceDiagnostic): Promise<void> {
    try {
      await this.#onDiagnostic(entry);
    }
    // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
    catch {
      this.#issue = {
        state: "degraded",
        message: "Streamer.bot diagnostics logging failed",
        occurredAt: this.#now().toISOString(),
        referenceId: entry.referenceId
      };
    }
  }
}

function requiredTwitchSubscriptions(available: Record<string, readonly string[]>): {
  readonly subscribed: readonly string[];
  readonly missing: readonly string[];
  readonly required: readonly StreamerBotSubscriptionSelection[];
} {
  const sourceKey = Object.keys(available).find((key) => key.toLowerCase() === "twitch");
  if (sourceKey === undefined) {
    throw new Error("Streamer.bot did not expose a Twitch event category");
  }

  const availableTypes = new Set(available[sourceKey]);
  const subscribed = supportedTwitchEventTypes.filter((type) => availableTypes.has(type));
  const missing = supportedTwitchEventTypes.filter((type) => !availableTypes.has(type));
  if (subscribed.length === 0) {
    throw new Error("Streamer.bot did not expose any supported Twitch events");
  }
  return { subscribed, missing, required: [{ sourceKey, eventTypes: subscribed }] };
}

function mergeSubscriptionSelections(
  required: readonly StreamerBotSubscriptionSelection[],
  configured: readonly StreamerBotSubscriptionSelection[]
): StreamerBotSubscriptionSelection[] {
  const merged = new Map<string, string[]>();
  for (const selection of [...required, ...configured]) {
    const eventTypes = merged.get(selection.sourceKey) ?? [];
    for (const eventType of selection.eventTypes) {
      if (!eventTypes.includes(eventType)) eventTypes.push(eventType);
    }
    merged.set(selection.sourceKey, eventTypes);
  }
  return Array.from(merged, ([sourceKey, eventTypes]) => ({ sourceKey, eventTypes }));
}

function subtractSubscriptionSelections(
  selections: readonly StreamerBotSubscriptionSelection[],
  excluded: readonly StreamerBotSubscriptionSelection[]
): StreamerBotSubscriptionSelection[] {
  const excludedPairs = new Set(excluded.flatMap((selection) =>
    selection.eventTypes.map((eventType) => `${JSON.stringify(selection.sourceKey)}:${JSON.stringify(eventType)}`)
  ));
  return selections.flatMap((selection) => {
    const eventTypes = selection.eventTypes.filter((eventType) =>
      !excludedPairs.has(`${JSON.stringify(selection.sourceKey)}:${JSON.stringify(eventType)}`)
    );
    return eventTypes.length === 0 ? [] : [{ sourceKey: selection.sourceKey, eventTypes }];
  });
}

function cloneSelection(selection: StreamerBotSubscriptionSelection): StreamerBotSubscriptionSelection {
  return { sourceKey: selection.sourceKey, eventTypes: [...selection.eventTypes] };
}

function cloneCatalog(catalog: Record<string, readonly string[]>): Record<string, readonly string[]> {
  return Object.fromEntries(Object.entries(catalog).map(([sourceKey, eventTypes]) => [sourceKey, [...eventTypes]]));
}

function safeRuntimeFailure(error: unknown): string {
  if (!(error instanceof Error)) return "Streamer.bot runtime could not be started";
  if (
    error.message.startsWith("Streamer.bot connection") ||
    error.message.startsWith("Streamer.bot did not expose") ||
    error.message.startsWith("Streamer.bot request")
  ) {
    return error.message;
  }
  return "Streamer.bot runtime could not be started";
}
