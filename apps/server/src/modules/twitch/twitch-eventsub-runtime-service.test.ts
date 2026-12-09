import { InMemorySecretStore } from "@stream-jams/test-support";
import { describe, expect, it } from "vitest";
import type { EventIngestionResult } from "../events/event-ingestion-service.js";
import type { TwitchAccount, TwitchAccountRepository } from "./twitch-account-repository.js";
import { createTwitchTokenSecretRef } from "./twitch-oauth-service.js";
import type { TwitchEventSubConnectionInput, TwitchEventSubStatus } from "./twitch-eventsub-client.js";
import { TwitchEventSubRuntimeService, type TwitchEventSubRuntimeServiceOptions } from "./twitch-eventsub-runtime-service.js";
import type { ProviderRegistrationRecord } from "../providers/sqlite-provider-registration-repository.js";
import { describeEventSourceContract } from "../events/event-source.contract.js";

describeEventSourceContract("Twitch EventSub", async () => {
  let active = false;
  const secretStore = new InMemorySecretStore();
  await secretStore.setSecret(createTwitchTokenSecretRef("141981764", "access_token"), "access-token-1");
  const eventSubClient = new RecordingEventSubClient();
  const connect = eventSubClient.connect.bind(eventSubClient);
  eventSubClient.connect = (input) => {
    connect(input);
    eventSubClient.setStatus(connectedClientStatus);
  };
  const source = new TwitchEventSubRuntimeService({
    registrations: { findActiveByKind: async (kind) => (active && kind === "twitch" ? twitchRegistrationRecord : null) },
    accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
    clientId: "client-id",
    eventSubClient,
    ingest: unusedIngest,
    secretStore,
    async validateConnectedAccount() {}
  });
  return { source, setActive: (next) => { active = next; } };
});

describe("TwitchEventSubRuntimeService", () => {
  it("connects the stored broadcaster with the access token and reports connection plus its own intake counts", async () => {
    const repository = new InMemoryTwitchAccountRepository(connectedAccount);
    const secretStore = new InMemorySecretStore();
    await secretStore.setSecret(createTwitchTokenSecretRef("141981764", "access_token"), "access-token-1");
    const eventSubClient = new RecordingEventSubClient({
      state: "connected",
      sessionId: "session-1",
      message: null,
      connectedAt: "2026-05-31T12:00:00.000Z",
      lastMessageAt: "2026-05-31T12:00:01.000Z",
      lastErrorAt: null,
      subscriptionTypes: ["channel.follow"],
      referenceId: null
    });
    let validationCount = 0;
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: repository,
      clientId: "client-id",
      eventSubClient,
      ingest: scriptedIngest([accepted, accepted, duplicate, accepted]),
      secretStore,
      async validateConnectedAccount() {
        validationCount += 1;
      }
    });
    for (let delivery = 0; delivery < 4; delivery += 1) await service.handleNotification({});

    await expect(service.connectStoredAccount()).resolves.toMatchObject({
      state: "connected",
      connectionState: "connected",
      sessionId: "session-1",
      acceptedCount: 3,
      duplicateCount: 1,
      rejectedCount: 0,
      subscriptionTypes: ["channel.follow"]
    });
    expect(eventSubClient.connectInputs).toEqual([
      {
        accessToken: "access-token-1",
        clientId: "client-id",
        account: {
          accountId: "141981764",
          scopes: [
            "bits:read",
            "channel:read:hype_train",
            "channel:read:polls",
            "channel:read:predictions",
            "channel:read:redemptions",
            "channel:read:subscriptions",
            "moderator:read:followers"
          ]
        }
      }
    ]);
    expect(validationCount).toBe(1);
  });

  it("reports an actionable authorization failure before opening EventSub", async () => {
    const eventSubClient = new RecordingEventSubClient();
    const diagnostics: { readonly message: string; readonly referenceId: string; readonly exception?: unknown }[] = [];
    const authorizationError = new Error("expired access token");
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
      clientId: "client-id",
      eventSubClient,
      ingest: unusedIngest,
      generateReferenceId: () => "ref-twitch-auth",
      onDiagnostic(entry) {
        diagnostics.push(entry);
      },
      secretStore: new InMemorySecretStore(),
      async validateConnectedAccount() {
        throw authorizationError;
      }
    });

    await expect(service.connectStoredAccount()).resolves.toMatchObject({
      state: "error",
      connectionState: "idle",
      message: "Twitch authorization could not be validated or refreshed",
      referenceId: "ref-twitch-auth"
    });
    expect(eventSubClient.connectInputs).toEqual([]);
    expect(eventSubClient.disconnectCount).toBe(1);
    expect(diagnostics).toEqual([{
      message: "Twitch authorization could not be validated or refreshed",
      referenceId: "ref-twitch-auth",
      exception: authorizationError
    }]);
  });

  it("blocks EventSub and records a reference-linked error when the saved grant is missing required scopes", async () => {
    const secretStore = new InMemorySecretStore();
    const eventSubClient = new RecordingEventSubClient();
    const diagnostics: { readonly message: string; readonly referenceId: string; readonly exception?: unknown }[] = [];
    await secretStore.setSecret(createTwitchTokenSecretRef("141981764", "access_token"), "access-token-1");
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository({ ...connectedAccount, scopes: ["bits:read"] }),
      clientId: "client-id",
      eventSubClient,
      ingest: unusedIngest,
      generateReferenceId: () => "ref-twitch-scopes",
      onDiagnostic(entry) {
        diagnostics.push(entry);
      },
      secretStore
    });

    await expect(service.connectStoredAccount()).resolves.toMatchObject({
      state: "error",
      message: "Twitch authorization update required. Reconnect Twitch to grant the added event permissions.",
      referenceId: "ref-twitch-scopes"
    });
    expect(eventSubClient.connectInputs).toEqual([]);
    expect(diagnostics).toEqual([{
      message: "Twitch authorization update required. Reconnect Twitch to grant the added event permissions.",
      referenceId: "ref-twitch-scopes"
    }]);
  });

  it("reports an actionable failure when the active Twitch source has no connected account", async () => {
    const eventSubClient = new RecordingEventSubClient();
    const diagnostics: { readonly message: string; readonly referenceId: string }[] = [];
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(null),
      clientId: "client-id",
      eventSubClient,
      ingest: unusedIngest,
      generateReferenceId: () => "ref-missing-account",
      onDiagnostic(entry) {
        diagnostics.push(entry);
      },
      secretStore: new InMemorySecretStore()
    });

    await expect(service.connectStoredAccount()).resolves.toMatchObject({
      state: "error",
      connectionState: "idle",
      message: "Twitch account connection is unavailable",
      referenceId: "ref-missing-account"
    });
    expect(eventSubClient.disconnectCount).toBe(1);
    expect(diagnostics).toEqual([{
      message: "Twitch account connection is unavailable",
      referenceId: "ref-missing-account"
    }]);
  });

  it("is degraded by its own rejected notification until its next accepted one; a duplicate does not clear it", async () => {
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
      clientId: "client-id",
      eventSubClient: new RecordingEventSubClient(connectedClientStatus),
      ingest: scriptedIngest([rejected, duplicate, accepted]),
      now: () => new Date("2026-05-31T13:00:00.000Z"),
      secretStore: new InMemorySecretStore()
    });

    await service.handleNotification({});
    const degraded = {
      state: "degraded",
      rejectedCount: 1,
      lastErrorAt: "2026-05-31T13:00:00.000Z",
      message: "Twitch EventSub notification was invalid",
      referenceId: "ref-twitch-intake"
    };
    expect(service.getStatus()).toMatchObject(degraded);

    await service.handleNotification({});
    expect(service.getStatus()).toMatchObject({ ...degraded, duplicateCount: 1 });

    await service.handleNotification({});
    expect(service.getStatus()).toMatchObject({
      state: "connected",
      acceptedCount: 1,
      duplicateCount: 1,
      rejectedCount: 1,
      lastEventAt: "2026-05-31T13:00:00.000Z",
      lastErrorAt: null,
      message: null,
      referenceId: null
    });
  });

  it("clears its intake problem when Stream Jams connects it again or disconnects it", async () => {
    const secretStore = new InMemorySecretStore();
    await secretStore.setSecret(createTwitchTokenSecretRef("141981764", "access_token"), "access-token-1");
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
      clientId: "client-id",
      eventSubClient: new RecordingEventSubClient(connectedClientStatus),
      ingest: scriptedIngest([rejected, rejected]),
      secretStore
    });

    await service.handleNotification({});
    expect(service.getStatus().state).toBe("degraded");
    await expect(service.connectStoredAccount()).resolves.toMatchObject({ state: "connected", message: null, rejectedCount: 1 });

    await service.handleNotification({});
    expect(service.getStatus().state).toBe("degraded");
    service.disconnect();
    expect(service.getStatus()).toMatchObject({ state: "idle", message: null, referenceId: null, rejectedCount: 2 });
  });

  it("does not bring back a cleared problem when a notification finishes after Twitch was connected again", async () => {
    const secretStore = new InMemorySecretStore();
    await secretStore.setSecret(createTwitchTokenSecretRef("141981764", "access_token"), "access-token-1");
    let finishIntake: (result: EventIngestionResult) => void = () => {};
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
      clientId: "client-id",
      eventSubClient: new RecordingEventSubClient(connectedClientStatus),
      ingest: () => new Promise((resolve) => {
        finishIntake = resolve;
      }),
      secretStore
    });

    const inFlight = service.handleNotification({});
    await service.connectStoredAccount();
    finishIntake(rejected);
    await inFlight;

    expect(service.getStatus()).toMatchObject({ state: "connected", message: null, referenceId: null, rejectedCount: 1 });
  });

  it("keeps its intake problem across an automatic socket reconnect", async () => {
    const eventSubClient = new RecordingEventSubClient(connectedClientStatus);
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
      clientId: "client-id",
      eventSubClient,
      ingest: scriptedIngest([rejected]),
      secretStore: new InMemorySecretStore()
    });
    await service.handleNotification({});

    eventSubClient.setStatus({ ...connectedClientStatus, state: "reconnecting", sessionId: null });
    expect(service.getStatus()).toMatchObject({ state: "reconnecting", message: null, referenceId: null });

    eventSubClient.setStatus({ ...connectedClientStatus, sessionId: "session-2" });
    expect(service.getStatus()).toMatchObject({
      state: "degraded",
      message: "Twitch EventSub notification was invalid",
      referenceId: "ref-twitch-intake"
    });
  });

  it("does not report its intake problem while Twitch is not connected", async () => {
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(null),
      clientId: "client-id",
      eventSubClient: new RecordingEventSubClient(),
      ingest: scriptedIngest([rejected]),
      secretStore: new InMemorySecretStore()
    });

    await service.handleNotification({});

    expect(service.getStatus()).toMatchObject({
      state: "idle",
      connectionState: "idle",
      rejectedCount: 1,
      lastErrorAt: null,
      message: null,
      referenceId: null
    });
  });

  it("counts an intake call that throws as rejected and rethrows it", async () => {
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
      clientId: "client-id",
      eventSubClient: new RecordingEventSubClient(connectedClientStatus),
      ingest: async () => {
        throw new Error("diagnostic log unavailable");
      },
      secretStore: new InMemorySecretStore()
    });

    await expect(service.handleNotification({})).rejects.toThrow("diagnostic log unavailable");
    expect(service.getStatus()).toMatchObject({
      state: "degraded",
      rejectedCount: 1,
      message: "Event ingestion diagnostics logging failed",
      referenceId: null
    });
  });

  it.each([
    [true, 1, 0],
    [false, 0, 1]
  ] as const)("syncing with an active Twitch registration %s connects %i times and disconnects %i times", async (active, connects, disconnects) => {
    const secretStore = new InMemorySecretStore();
    await secretStore.setSecret(createTwitchTokenSecretRef("141981764", "access_token"), "access-token-1");
    const eventSubClient = new RecordingEventSubClient();
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(active),
      accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
      clientId: "client-id",
      eventSubClient,
      ingest: unusedIngest,
      secretStore,
      async validateConnectedAccount() {}
    });

    await service.syncActiveRegistration();

    expect(eventSubClient.connectInputs).toHaveLength(connects);
    expect(eventSubClient.disconnectCount).toBe(disconnects);
  });

  it("reports connection startup failures without exposing token values", async () => {
    const secretStore = new InMemorySecretStore();
    await secretStore.setSecret(createTwitchTokenSecretRef("141981764", "access_token"), "access-token-secret");
    const startupError = new Error("access-token-secret leaked by runtime");
    const eventSubClient = new RecordingEventSubClient(undefined, startupError);
    const diagnostics: { readonly message: string; readonly referenceId: string }[] = [];
    const service = new TwitchEventSubRuntimeService({
      registrations: twitchRegistrations(true),
      accountRepository: new InMemoryTwitchAccountRepository(connectedAccount),
      clientId: "client-id",
      eventSubClient,
      ingest: unusedIngest,
      generateReferenceId: () => "ref-twitch-runtime-1",
      onDiagnostic(entry) {
        diagnostics.push(entry);
      },
      now: () => new Date("2026-05-31T13:00:00.000Z"),
      secretStore
    });

    await expect(service.connectStoredAccount()).resolves.toMatchObject({
      state: "error",
      connectionState: "idle",
      lastErrorAt: "2026-05-31T13:00:00.000Z",
      message: "Twitch EventSub WebSocket could not be started",
      referenceId: "ref-twitch-runtime-1"
    });
    service.getStatus();
    service.getStatus();
    expect(diagnostics).toEqual([{
      message: "Twitch EventSub WebSocket could not be started",
      referenceId: "ref-twitch-runtime-1",
      exception: startupError
    }]);
    expect(JSON.stringify(service.getStatus())).not.toContain("access-token-secret");
  });
});

const connectedAccount: TwitchAccount = {
  accountId: "141981764",
  login: "streamer",
  displayName: "Streamer",
  scopes: [
    "bits:read",
    "channel:read:hype_train",
    "channel:read:polls",
    "channel:read:predictions",
    "channel:read:redemptions",
    "channel:read:subscriptions",
    "moderator:read:followers"
  ],
  connectedAt: "2026-05-31T11:00:00.000Z",
  updatedAt: "2026-05-31T11:00:00.000Z"
};

const twitchRegistrationRecord = { provider: { id: "provider-twitch", kind: "twitch" } } as ProviderRegistrationRecord;

function twitchRegistrations(active: boolean): TwitchEventSubRuntimeServiceOptions["registrations"] {
  return { findActiveByKind: async (kind) => (active && kind === "twitch" ? twitchRegistrationRecord : null) };
}

class RecordingEventSubClient {
  readonly connectInputs: TwitchEventSubConnectionInput[] = [];
  disconnectCount = 0;
  #status: TwitchEventSubStatus;

  constructor(status?: TwitchEventSubStatus, private readonly connectError?: Error) {
    this.#status =
      status ?? {
        state: "idle",
        sessionId: null,
        message: null,
        connectedAt: null,
        lastMessageAt: null,
        lastErrorAt: null,
        subscriptionTypes: [],
        referenceId: null
      };
  }

  connect(input: TwitchEventSubConnectionInput): void {
    if (this.connectError !== undefined) {
      throw this.connectError;
    }

    this.connectInputs.push(input);
  }

  disconnect(): void {
    this.disconnectCount += 1;
    this.#status = {
      state: "idle",
      sessionId: null,
      message: null,
      connectedAt: null,
      lastMessageAt: null,
      lastErrorAt: null,
      subscriptionTypes: [],
      referenceId: null
    };
  }

  getStatus(): TwitchEventSubStatus {
    return this.#status;
  }

  /** Simulates the client changing state on its own, as in an automatic socket reconnect. */
  setStatus(status: TwitchEventSubStatus): void {
    this.#status = status;
  }
}

const accepted: EventIngestionResult = { status: "accepted", event: {} as never };
const duplicate: EventIngestionResult = { status: "duplicate", messageId: "message-1" };
const rejected: EventIngestionResult = {
  status: "rejected",
  message: "Twitch EventSub notification was invalid",
  referenceId: "ref-twitch-intake"
};

/** Intake that returns the given outcomes in order, one per notification. */
function scriptedIngest(results: readonly EventIngestionResult[]): () => Promise<EventIngestionResult> {
  let next = 0;
  return async () => {
    const result = results[next];
    next += 1;
    if (result === undefined) throw new Error("No scripted intake result is left");
    return result;
  };
}

async function unusedIngest(): Promise<EventIngestionResult> {
  throw new Error("This test delivers no notifications");
}

const connectedClientStatus: TwitchEventSubStatus = {
  state: "connected",
  sessionId: "session-1",
  message: null,
  connectedAt: "2026-05-31T12:00:00.000Z",
  lastMessageAt: "2026-05-31T12:00:01.000Z",
  lastErrorAt: null,
  subscriptionTypes: ["channel.follow"],
  referenceId: null
};

class InMemoryTwitchAccountRepository implements Pick<TwitchAccountRepository, "findConnectedAccount"> {
  constructor(private readonly account: TwitchAccount | null) {}

  async findConnectedAccount(): Promise<TwitchAccount | null> {
    return this.account;
  }
}
