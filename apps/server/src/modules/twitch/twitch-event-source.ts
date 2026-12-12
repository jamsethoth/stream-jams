import { randomBytes } from "node:crypto";
import type { SecretStore } from "@stream-jams/core";
import type { EventIntakeResult, EventIntakeService } from "../events/event-intake-service.js";
import {
  getTwitchEventSubDiagnosticContext,
  normalizeTwitchEventSubNotification,
  TwitchEventNormalizationError
} from "./twitch-event-normalizer.js";
import type { EventSource, EventSourceWarnings } from "../events/event-source.js";
import type { SqliteProviderRegistrationRepository } from "../providers/sqlite-provider-registration-repository.js";
import { runtimeSecretStoreUnavailableMessage } from "../security/runtime-secret-store.js";
import type { TwitchAccountRepository } from "./twitch-account-repository.js";
import {
  createTwitchTokenSecretRef,
  defaultTwitchOAuthScopes,
  missingTwitchScopes
} from "./twitch-oauth-service.js";
import type {
  TwitchEventSubClient,
  TwitchEventSubConnectionState,
  TwitchEventSubStatus
} from "./twitch-eventsub-client.js";

export type TwitchEventSourceState =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "degraded"
  | "error";

export interface TwitchEventSourceStatus {
  readonly state: TwitchEventSourceState;
  readonly connectionState: TwitchEventSubConnectionState;
  readonly sessionId: string | null;
  readonly connectedAt: string | null;
  readonly lastMessageAt: string | null;
  readonly subscriptionTypes: readonly string[];
  readonly acceptedCount: number;
  readonly duplicateCount: number;
  readonly rejectedCount: number;
  readonly lastEventAt: string | null;
  readonly lastErrorAt: string | null;
  readonly message: string | null;
  readonly referenceId: string | null;
}

export interface TwitchEventSourceDiagnostic {
  readonly message: string;
  readonly referenceId: string;
  readonly exception?: unknown;
}

export interface TwitchEventSourceOptions {
  readonly accountRepository: Pick<TwitchAccountRepository, "findConnectedAccount">;
  /** Finds whether a Twitch event source registration is active. */
  readonly registrations: Pick<SqliteProviderRegistrationRepository, "findActiveByKind">;
  readonly clientId: string;
  readonly eventSubClient: Pick<TwitchEventSubClient, "connect" | "disconnect" | "getStatus">;
  /** Delivers one EventSub notification to event intake and reports its outcome. */
  readonly ingest: (message: unknown) => Promise<EventIntakeResult>;
  readonly now?: (() => Date) | undefined;
  readonly secretStore: Pick<SecretStore, "getSecret">;
  readonly generateReferenceId?: (() => string) | undefined;
  readonly onDiagnostic?: ((entry: TwitchEventSourceDiagnostic) => void | Promise<void>) | undefined;
  readonly validateConnectedAccount?: (() => void | Promise<void>) | undefined;
}

interface RuntimeSyncError {
  readonly message: string;
  readonly occurredAt: string;
  readonly referenceId: string;
}

/** Normalizes one EventSub notification and hands it to event intake; a payload that fails normalization is rejected. */
export async function ingestTwitchEventSubNotification(
  intake: Pick<EventIntakeService, "ingestNormalizedEvent" | "reject">,
  message: unknown
): Promise<EventIntakeResult> {
  let event: ReturnType<typeof normalizeTwitchEventSubNotification>;
  try {
    event = normalizeTwitchEventSubNotification(message);
  } catch (error) {
    return intake.reject({
      code: "EVENT_INGESTION_FAILED",
      message: error instanceof TwitchEventNormalizationError ? error.message : "Twitch EventSub ingestion failed",
      exception: error,
      ...getTwitchEventSubDiagnosticContext(message)
    });
  }
  return intake.ingestNormalizedEvent(event, undefined, "Twitch EventSub ingestion failed");
}

export class TwitchEventSource implements EventSource {
  readonly kind = "twitch";
  readonly diagnosticsLabel = "Twitch EventSub";
  readonly #accountRepository: Pick<TwitchAccountRepository, "findConnectedAccount">;
  readonly #registrations: TwitchEventSourceOptions["registrations"];
  readonly #clientId: string;
  readonly #eventSubClient: Pick<TwitchEventSubClient, "connect" | "disconnect" | "getStatus">;
  readonly #ingest: TwitchEventSourceOptions["ingest"];
  readonly #now: () => Date;
  readonly #secretStore: Pick<SecretStore, "getSecret">;
  readonly #generateReferenceId: () => string;
  readonly #onDiagnostic: NonNullable<TwitchEventSourceOptions["onDiagnostic"]>;
  readonly #validateConnectedAccount: NonNullable<TwitchEventSourceOptions["validateConnectedAccount"]>;
  #runtimeError: RuntimeSyncError | null = null;
  // Intake outcomes of events this source delivered; another source's intake never changes them.
  #acceptedCount = 0;
  #duplicateCount = 0;
  #rejectedCount = 0;
  #lastEventAt: string | null = null;
  #lastRejection: { readonly at: string; readonly referenceId: string | null } | null = null;
  #connectionGeneration = 0;

  constructor(options: TwitchEventSourceOptions) {
    this.#accountRepository = options.accountRepository;
    this.#registrations = options.registrations;
    this.#clientId = options.clientId;
    this.#eventSubClient = options.eventSubClient;
    this.#ingest = options.ingest;
    this.#now = options.now ?? (() => new Date());
    this.#secretStore = options.secretStore;
    this.#generateReferenceId = options.generateReferenceId ?? generateReferenceId;
    this.#onDiagnostic = options.onDiagnostic ?? (() => {});
    this.#validateConnectedAccount = options.validateConnectedAccount ?? (() => {});
  }

  async syncActiveRegistration(): Promise<TwitchEventSourceStatus> {
    if (await this.#registrations.findActiveByKind("twitch") === null) {
      this.disconnect();
      return this.getStatus();
    }
    return this.connectStoredAccount();
  }

  async connectStoredAccount(): Promise<TwitchEventSourceStatus> {
    try {
      await this.#validateConnectedAccount();
    } catch (error) {
      this.#eventSubClient.disconnect();
      await this.#recordRuntimeError("Twitch authorization could not be validated or refreshed", error);
      return this.getStatus();
    }

    const account = await this.#accountRepository.findConnectedAccount();
    if (account === null) {
      this.#eventSubClient.disconnect();
      await this.#recordRuntimeError("Twitch account connection is unavailable");
      return this.getStatus();
    }

    if (missingTwitchScopes(account.scopes, defaultTwitchOAuthScopes).length > 0) {
      this.#eventSubClient.disconnect();
      await this.#recordRuntimeError("Twitch authorization update required. Reconnect Twitch to grant the added event permissions.");
      return this.getStatus();
    }

    if (this.#clientId.trim() === "") {
      this.#eventSubClient.disconnect();
      await this.#recordRuntimeError("Twitch EventSub client ID is not configured");
      return this.getStatus();
    }

    let accessToken: string | null;
    try {
      accessToken = await this.#secretStore.getSecret(createTwitchTokenSecretRef(account.accountId, "access_token"));
    } catch (error) {
      this.#eventSubClient.disconnect();
      await this.#recordRuntimeError(runtimeSecretStoreUnavailableMessage, error);
      return this.getStatus();
    }

    if (accessToken === null) {
      this.#eventSubClient.disconnect();
      await this.#recordRuntimeError("Twitch EventSub access token is unavailable");
      return this.getStatus();
    }

    try {
      this.#eventSubClient.connect({
        account: {
          accountId: account.accountId,
          scopes: account.scopes
        },
        accessToken,
        clientId: this.#clientId
      });
      this.#runtimeError = null;
      this.#resetIntake();
    } catch (error) {
      this.#eventSubClient.disconnect();
      await this.#recordRuntimeError("Twitch EventSub WebSocket could not be started", error);
    }

    return this.getStatus();
  }

  disconnect(): void {
    this.#runtimeError = null;
    this.#resetIntake();
    this.#eventSubClient.disconnect();
  }

  /** Sends one EventSub notification through event intake and counts the outcome against this source. */
  async handleNotification(message: unknown): Promise<void> {
    // A notification still in intake when Stream Jams connects or disconnects the source belongs to the old
    // connection, so it must not count toward the new one.
    const connection = this.#connectionGeneration;
    const current = () => connection === this.#connectionGeneration;
    let result: EventIntakeResult;
    try {
      result = await this.#ingest(message);
    } catch (error) {
      if (current()) this.#recordRejection(null);
      throw error;
    }
    if (!current()) return;

    if (result.status === "accepted") {
      this.#acceptedCount += 1;
      this.#lastEventAt = this.#now().toISOString();
    } else if (result.status === "duplicate") {
      this.#duplicateCount += 1;
    } else {
      this.#recordRejection(result.referenceId);
    }
  }

  getWarnings(): EventSourceWarnings {
    return {
      rejectedEventCount: this.#rejectedCount,
      lastRejectedAt: this.#lastRejection?.at ?? null,
      lastRejectionReferenceId: this.#lastRejection?.referenceId ?? null,
      missingEventTypes: []
    };
  }

  #recordRejection(referenceId: string | null): void {
    this.#rejectedCount += 1;
    this.#lastRejection = { at: this.#now().toISOString(), referenceId };
  }

  #resetIntake(): void {
    this.#acceptedCount = 0;
    this.#duplicateCount = 0;
    this.#rejectedCount = 0;
    this.#lastRejection = null;
    this.#connectionGeneration += 1;
  }

  async reportAuthorizationFailure(): Promise<TwitchEventSourceStatus> {
    this.#eventSubClient.disconnect();
    await this.#recordRuntimeError("Twitch authorization could not be validated or refreshed");
    return this.getStatus();
  }

  getStatus(): TwitchEventSourceStatus {
    const connectionStatus = this.#eventSubClient.getStatus();
    return {
      state: resolveRuntimeState(connectionStatus, this.#runtimeError),
      connectionState: connectionStatus.state,
      sessionId: connectionStatus.sessionId,
      connectedAt: connectionStatus.connectedAt,
      lastMessageAt: connectionStatus.lastMessageAt,
      subscriptionTypes: connectionStatus.subscriptionTypes,
      acceptedCount: this.#acceptedCount,
      duplicateCount: this.#duplicateCount,
      rejectedCount: this.#rejectedCount,
      lastEventAt: this.#lastEventAt,
      lastErrorAt: this.#runtimeError?.occurredAt ?? connectionStatus.lastErrorAt ?? null,
      message: this.#runtimeError?.message ?? connectionStatus.message ?? null,
      referenceId: this.#runtimeError?.referenceId ?? connectionStatus.referenceId ?? null
    };
  }

  async #recordRuntimeError(message: string, exception?: unknown): Promise<void> {
    const referenceId = this.#generateReferenceId();
    this.#runtimeError = {
      message,
      occurredAt: this.#now().toISOString(),
      referenceId
    };
    try {
      await this.#onDiagnostic({ message, referenceId, ...(exception === undefined ? {} : { exception }) });
    }
    // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
    catch {
      this.#runtimeError = {
        ...this.#runtimeError,
        message: "Twitch EventSub diagnostics logging failed"
      };
    }
  }
}

function generateReferenceId(): string {
  return `ref_${randomBytes(12).toString("base64url")}`;
}

function resolveRuntimeState(
  connectionStatus: TwitchEventSubStatus,
  runtimeError: RuntimeSyncError | null
): TwitchEventSourceState {
  if (runtimeError !== null || connectionStatus.state === "error") {
    return "error";
  }

  if (connectionStatus.state === "connected") {
    return "connected";
  }

  if (connectionStatus.state === "connecting" || connectionStatus.state === "reconnecting") {
    return connectionStatus.state;
  }

  return "idle";
}
