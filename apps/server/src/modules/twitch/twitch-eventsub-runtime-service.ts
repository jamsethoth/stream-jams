import { randomBytes } from "node:crypto";
import type { SecretStore } from "@stream-jams/core";
import type { EventIngestionResult, EventIngestionService } from "../events/event-ingestion-service.js";
import {
  getTwitchEventSubDiagnosticContext,
  normalizeTwitchEventSubNotification,
  TwitchEventNormalizationError
} from "./twitch-event-normalizer.js";
import type { EventSource } from "../events/event-source.js";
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

export type TwitchEventSubRuntimeState =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "degraded"
  | "error";

export interface TwitchEventSubRuntimeStatus {
  readonly state: TwitchEventSubRuntimeState;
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

export interface TwitchEventSubRuntimeDiagnostic {
  readonly message: string;
  readonly referenceId: string;
  readonly exception?: unknown;
}

export interface TwitchEventSubRuntimeServiceOptions {
  readonly accountRepository: Pick<TwitchAccountRepository, "findConnectedAccount">;
  /** Finds whether a Twitch event source registration is active. */
  readonly registrations: Pick<SqliteProviderRegistrationRepository, "findActiveByKind">;
  readonly clientId: string;
  readonly eventSubClient: Pick<TwitchEventSubClient, "connect" | "disconnect" | "getStatus">;
  /** Delivers one EventSub notification to event intake and reports its outcome. */
  readonly ingest: (message: unknown) => Promise<EventIngestionResult>;
  readonly now?: (() => Date) | undefined;
  readonly secretStore: Pick<SecretStore, "getSecret">;
  readonly generateReferenceId?: (() => string) | undefined;
  readonly onDiagnostic?: ((entry: TwitchEventSubRuntimeDiagnostic) => void | Promise<void>) | undefined;
  readonly validateConnectedAccount?: (() => void | Promise<void>) | undefined;
}

interface RuntimeSyncError {
  readonly message: string;
  readonly occurredAt: string;
  readonly referenceId: string;
}

interface IntakeIssue {
  readonly message: string;
  readonly occurredAt: string;
  readonly referenceId: string | null;
}

/** Normalizes one EventSub notification and hands it to event intake; a payload that fails normalization is rejected. */
export async function ingestTwitchEventSubNotification(
  intake: Pick<EventIngestionService, "ingestNormalizedEvent" | "reject">,
  message: unknown
): Promise<EventIngestionResult> {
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

export class TwitchEventSubRuntimeService implements EventSource {
  readonly kind = "twitch";
  readonly diagnosticsLabel = "Twitch EventSub";
  readonly #accountRepository: Pick<TwitchAccountRepository, "findConnectedAccount">;
  readonly #registrations: TwitchEventSubRuntimeServiceOptions["registrations"];
  readonly #clientId: string;
  readonly #eventSubClient: Pick<TwitchEventSubClient, "connect" | "disconnect" | "getStatus">;
  readonly #ingest: TwitchEventSubRuntimeServiceOptions["ingest"];
  readonly #now: () => Date;
  readonly #secretStore: Pick<SecretStore, "getSecret">;
  readonly #generateReferenceId: () => string;
  readonly #onDiagnostic: NonNullable<TwitchEventSubRuntimeServiceOptions["onDiagnostic"]>;
  readonly #validateConnectedAccount: NonNullable<TwitchEventSubRuntimeServiceOptions["validateConnectedAccount"]>;
  #runtimeError: RuntimeSyncError | null = null;
  // Intake outcomes of events this source delivered; another source's intake never changes them.
  #acceptedCount = 0;
  #duplicateCount = 0;
  #rejectedCount = 0;
  #lastEventAt: string | null = null;
  #intakeIssue: IntakeIssue | null = null;
  #connectionGeneration = 0;

  constructor(options: TwitchEventSubRuntimeServiceOptions) {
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

  async syncActiveRegistration(): Promise<TwitchEventSubRuntimeStatus> {
    if (await this.#registrations.findActiveByKind("twitch") === null) {
      this.disconnect();
      return this.getStatus();
    }
    return this.connectStoredAccount();
  }

  async connectStoredAccount(): Promise<TwitchEventSubRuntimeStatus> {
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
      this.#intakeIssue = null;
      this.#connectionGeneration += 1;
    } catch (error) {
      this.#eventSubClient.disconnect();
      await this.#recordRuntimeError("Twitch EventSub WebSocket could not be started", error);
    }

    return this.getStatus();
  }

  disconnect(): void {
    this.#runtimeError = null;
    this.#intakeIssue = null;
    this.#connectionGeneration += 1;
    this.#eventSubClient.disconnect();
  }

  /** Sends one EventSub notification through event intake and records the outcome against this source. */
  async handleNotification(message: unknown): Promise<void> {
    // A notification still in intake when the source is connected again or disconnected must not bring back
    // a problem that the connection change cleared. Its outcome is still counted.
    const connection = this.#connectionGeneration;
    const setIntakeIssue = (issue: IntakeIssue | null) => {
      if (connection === this.#connectionGeneration) this.#intakeIssue = issue;
    };
    let result: EventIngestionResult;
    try {
      result = await this.#ingest(message);
    } catch (error) {
      this.#rejectedCount += 1;
      setIntakeIssue({
        message: "Event ingestion diagnostics logging failed",
        occurredAt: this.#now().toISOString(),
        referenceId: null
      });
      throw error;
    }

    if (result.status === "accepted") {
      this.#acceptedCount += 1;
      this.#lastEventAt = this.#now().toISOString();
      setIntakeIssue(null);
    } else if (result.status === "duplicate") {
      this.#duplicateCount += 1;
    } else {
      this.#rejectedCount += 1;
      setIntakeIssue({
        message: result.message,
        occurredAt: this.#now().toISOString(),
        referenceId: result.referenceId
      });
    }
  }

  async reportAuthorizationFailure(): Promise<TwitchEventSubRuntimeStatus> {
    this.#eventSubClient.disconnect();
    await this.#recordRuntimeError("Twitch authorization could not be validated or refreshed");
    return this.getStatus();
  }

  getStatus(): TwitchEventSubRuntimeStatus {
    const connectionStatus = this.#eventSubClient.getStatus();
    const intakeIssue = connectionStatus.state === "connected" ? this.#intakeIssue : null;
    return {
      state: resolveRuntimeState(connectionStatus, intakeIssue !== null, this.#runtimeError),
      connectionState: connectionStatus.state,
      sessionId: connectionStatus.sessionId,
      connectedAt: connectionStatus.connectedAt,
      lastMessageAt: connectionStatus.lastMessageAt,
      subscriptionTypes: connectionStatus.subscriptionTypes,
      acceptedCount: this.#acceptedCount,
      duplicateCount: this.#duplicateCount,
      rejectedCount: this.#rejectedCount,
      lastEventAt: this.#lastEventAt,
      lastErrorAt: this.#runtimeError?.occurredAt
        ?? connectionStatus.lastErrorAt
        ?? intakeIssue?.occurredAt
        ?? null,
      message: this.#runtimeError?.message
        ?? connectionStatus.message
        ?? intakeIssue?.message
        ?? null,
      referenceId: this.#runtimeError?.referenceId
        ?? connectionStatus.referenceId
        ?? intakeIssue?.referenceId
        ?? null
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
  hasIntakeIssue: boolean,
  runtimeError: RuntimeSyncError | null
): TwitchEventSubRuntimeState {
  if (runtimeError !== null || connectionStatus.state === "error") {
    return "error";
  }

  if (connectionStatus.state === "connected" && hasIntakeIssue) {
    return "degraded";
  }

  if (connectionStatus.state === "connected") {
    return "connected";
  }

  if (connectionStatus.state === "connecting" || connectionStatus.state === "reconnecting") {
    return connectionStatus.state;
  }

  return "idle";
}
