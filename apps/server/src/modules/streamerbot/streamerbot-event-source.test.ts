import type { EffectTrigger, ExternalEventIdentity, NormalizedStreamEvent, SecretRef, StreamerBotSubscriptionSelection } from "@stream-jams/core";
import { describe, expect, it } from "vitest";
import type { ProviderRegistrationRecord } from "../providers/sqlite-provider-registration-repository.js";
import { describeEventSourceContract } from "../events/event-source.contract.js";
import type {
  StreamerBotClientStatus,
  StreamerBotConnectionInput,
  StreamerBotEventEnvelope,
  StreamerBotInvalidEvent
} from "./streamerbot-client.js";
import {
  StreamerBotEventSource,
  type StreamerBotEventSourceClient,
  type StreamerBotEventSourceDiagnostic
} from "./streamerbot-event-source.js";

describeEventSourceContract("Streamer.bot", () => {
  const client = new FakeClient({ Twitch: supportedEvents });
  let hold = Promise.resolve();
  let entered = () => {};
  const source = runtime({
    client,
    active: null,
    async ingestNormalizedEvent() {
      entered();
      await hold;
      return { status: "rejected", message: "Streamer.bot event was invalid", referenceId: "ref-intake-rejected" };
    }
  });
  return {
    source,
    setActive: (active) => source.setActive(active ? registration() : null),
    async startRejectedEvent() {
      let release = () => {};
      hold = new Promise((resolve) => { release = resolve; });
      const held = new Promise<void>((resolve) => { entered = resolve; });
      const delivery = client.emit(validRaidEnvelope());
      await held;
      return async () => {
        release();
        await delivery;
      };
    }
  };
});

describe("StreamerBotEventSource", () => {
  it("blocks unsafe legacy connection fields without dialing or exposing them", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const active = registration();
    const service = runtime({ client, active: { ...active, configuration: { ...active.configuration, host: "user:secret-sentinel@remote.example" } } });
    await service.syncActiveRegistration();
    expect(client.connectInputs).toEqual([]);
    expect(service.getStatus().state).toBe("error");
    expect(JSON.stringify(service.getStatus())).not.toContain("secret-sentinel");
  });

  it("requires explicit local consent when no password is stored", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const active = registration();
    const service = runtime({ client, active: { ...active, configuration: { ...active.configuration, allowUnauthenticatedLocalConnection: false } } });
    await service.syncActiveRegistration();
    expect(client.connectInputs).toEqual([]);
    expect(service.getStatus().message).toContain("explicit consent");
  });
  it("connects the active registration, resolves its secret, and preserves the discovered category key", async () => {
    const client = new FakeClient({
      tWiTcH: [...supportedEvents, "ChatMessage"]
    });
    const secretReads: SecretRef[] = [];
    const service = runtime({
      client,
      active: registration({ secretRef: { namespace: "streamerbot", accountId: "provider-streamerbot", name: "password" } }),
      async getSecret(ref) {
        secretReads.push(ref);
        return "secret-password";
      }
    });

    await service.syncActiveRegistration();

    expect(secretReads).toEqual([{ namespace: "streamerbot", accountId: "provider-streamerbot", name: "password" }]);
    expect(client.connectInputs).toEqual([{
      protocol: "ws",
      host: "127.0.0.1",
      port: 8080,
      endpoint: "/",
      allowUnauthenticatedLocalConnection: true,
      password: "secret-password"
    }]);
    expect(client.subscriptions).toEqual([{
      sourceKey: "tWiTcH",
      eventTypes: supportedEvents
    }]);
    expect(service.getStatus()).toMatchObject({
      state: "connected",
      activeProviderId: "provider-streamerbot",
      subscribedEventTypes: supportedEvents,
      missingEventTypes: [],
      message: null
    });
  });

  it("subscribes to available supported events, stays connected and reports missing types as a warning", async () => {
    const client = new FakeClient({ twitch: ["Follow", "GiftSub", "PollCompleted"] });
    const diagnostics: StreamerBotEventSourceDiagnostic[] = [];
    const service = runtime({ client, active: registration(), onDiagnostic: (entry) => { diagnostics.push(entry); } });
    const missing = supportedEvents.filter((eventType) => !["Follow", "GiftSub", "PollCompleted"].includes(eventType));

    await service.syncActiveRegistration();

    expect(client.subscriptions).toEqual([{
      sourceKey: "twitch",
      eventTypes: ["Follow", "GiftSub", "PollCompleted"]
    }]);
    expect(service.getStatus()).toMatchObject({
      state: "connected",
      subscribedEventTypes: ["Follow", "GiftSub", "PollCompleted"],
      missingEventTypes: missing,
      message: null,
      referenceId: null
    });
    expect(service.getWarnings().missingEventTypes).toEqual(missing);
    expect(diagnostics).toEqual([expect.objectContaining({
      level: "warn",
      message: `Streamer.bot is missing supported Twitch events: ${missing.join(", ")}`
    })]);
  });

  it("resubscribes the expanded discovered catalog after a reconnect", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const service = runtime({ client, active: registration() });

    await service.syncActiveRegistration();
    client.setStatus(status("idle"));
    await service.syncActiveRegistration();

    expect(client.subscriptions).toEqual([
      { sourceKey: "Twitch", eventTypes: supportedEvents },
      { sourceKey: "Twitch", eventTypes: supportedEvents }
    ]);
    expect(client.subscriptions.flatMap((selection) => selection.eventTypes)).not.toContain("HypeTrainLevelUp");
  });

  it("unions explicit custom subscriptions with supported Twitch events without duplicates", async () => {
    const client = new FakeClient({ Twitch: supportedEvents, OBS: ["SceneChanged", "RecordingStarted"] });
    const service = runtime({
      client,
      active: registration({
        externalSubscriptions: [
          { sourceKey: "Twitch", eventTypes: ["RewardRedemption"] },
          { sourceKey: "OBS", eventTypes: ["SceneChanged"] }
        ]
      })
    });

    await service.syncActiveRegistration();

    expect(client.subscriptionBatches).toEqual([[
      { sourceKey: "Twitch", eventTypes: supportedEvents },
      { sourceKey: "OBS", eventTypes: ["SceneChanged"] }
    ]]);
  });

  it("subscribes identities bus consumers registered and publishes their events with the payload", async () => {
    const client = new FakeClient({ Twitch: supportedEvents, general: ["Custom", "Test"] });
    const published: Array<{ readonly eventId: string; readonly triggers: readonly EffectTrigger[]; readonly payload: unknown }> = [];
    const service = runtime({
      client,
      active: registration(),
      consumerExternalEvents: [videoIdentity],
      async ingestEffectTriggers(eventId, triggers, payload) { published.push({ eventId, triggers, payload }); return { status: "accepted", eventId }; }
    });
    await service.syncActiveRegistration();

    // The advertised source key is used even when its case differs from the registration.
    expect(client.subscriptionBatches).toEqual([[
      { sourceKey: "Twitch", eventTypes: supportedEvents },
      { sourceKey: "general", eventTypes: ["Custom"] }
    ]]);
    const data = { source: "StreamJams", type: "VideoShoutout" };
    await client.emit({ timeStamp: "2026-07-17T12:00:00.000Z", event: { source: "general", type: "Custom" }, data });
    expect(published).toEqual([{
      eventId: expect.any(String),
      triggers: [expect.objectContaining({ kind: "streamerbot-event", sourceKey: "general", eventType: "Custom" })],
      payload: data
    }]);
    expect(service.getStatus().state).toBe("connected");
  });

  it("does not subscribe consumer identities without a registration or when Streamer.bot does not advertise them", async () => {
    const withoutConsumer = new FakeClient({ Twitch: supportedEvents, General: ["Custom"] });
    await runtime({ client: withoutConsumer, active: registration() }).syncActiveRegistration();
    expect(withoutConsumer.subscriptionBatches).toEqual([[{ sourceKey: "Twitch", eventTypes: supportedEvents }]]);

    const notAdvertised = new FakeClient({ Twitch: supportedEvents, General: ["Test"] });
    await runtime({ client: notAdvertised, active: registration(), consumerExternalEvents: [videoIdentity] }).syncActiveRegistration();
    expect(notAdvertised.subscriptionBatches).toEqual([[{ sourceKey: "Twitch", eventTypes: supportedEvents }]]);
  });

  it("forwards a configured custom event and ignores an unsubscribed event", async () => {
    const client = new FakeClient({ Twitch: supportedEvents, OBS: ["SceneChanged", "RecordingStarted"] });
    const batches: Array<readonly EffectTrigger[]> = [];
    const diagnostics: StreamerBotEventSourceDiagnostic[] = [];
    const service = runtime({
      client,
      active: registration({ externalSubscriptions: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }] }),
      async ingestEffectTriggers(_eventId, triggers) {
        batches.push([...triggers]);
        return { status: "accepted", eventId: triggers[0]?.eventId ?? "missing" };
      },
      onDiagnostic(entry) { diagnostics.push(entry); }
    });
    await service.syncActiveRegistration();

    await client.emit({
      timeStamp: "2026-07-17T12:04:00.000Z",
      event: { source: "OBS", type: "SceneChanged" },
      data: { eventId: "obs-event-1", sceneName: "Live", command: "not-trusted" }
    });
    await client.emit({
      timeStamp: "2026-07-17T12:05:00.000Z",
      event: { source: "OBS", type: "RecordingStarted" },
      data: { eventId: "obs-event-2" }
    });

    expect(batches).toEqual([[{
      kind: "streamerbot-event",
      eventId: expect.stringMatching(/^streamerbot:[a-f0-9]{64}$/u),
      occurredAt: "2026-07-17T12:04:00.000Z",
      providerId: "provider-streamerbot",
      sourceKey: "OBS",
      eventType: "SceneChanged",
      summary: "Live",
      userName: ""
    }]]);
    expect(JSON.stringify(batches)).not.toContain("not-trusted");
    expect(diagnostics).toContainEqual(expect.objectContaining({
      level: "info",
      message: "Unsupported Streamer.bot event was ignored",
      source: "OBS",
      type: "RecordingStarted"
    }));
  });

  it("forwards reward and configured source/type facets together with one event ID", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const deliveries: Array<{ event: NormalizedStreamEvent; triggers: readonly EffectTrigger[] }> = [];
    const service = runtime({
      client,
      active: registration({
        twitchBroadcasterId: "broadcaster-1",
        externalSubscriptions: [{ sourceKey: "Twitch", eventTypes: ["RewardRedemption"] }]
      }),
      async ingestNormalizedEvent(event, triggers) {
        deliveries.push({ event, triggers });
        return { status: "accepted", event };
      }
    });
    await service.syncActiveRegistration();

    await client.emit({
      timeStamp: "2026-07-17T12:04:00.000Z",
      event: { source: "Twitch", type: "RewardRedemption" },
      data: {
        redemptionId: "redemption-1",
        user: { id: "viewer-1", name: "Viewer" },
        rewardId: "reward-1",
        rewardName: "Renamed reward",
        createdAt: "2026-07-17T12:04:00.000Z"
      }
    });

    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]?.triggers).toEqual([
      expect.objectContaining({ kind: "twitch-reward", broadcasterId: "broadcaster-1", rewardId: "reward-1" }),
      expect.objectContaining({ kind: "streamerbot-event", sourceKey: "Twitch", eventType: "RewardRedemption" })
    ]);
    expect(new Set(deliveries[0]?.triggers.map((trigger) => trigger.eventId))).toEqual(
      new Set([deliveries[0]?.event.id])
    );
  });

  it("uses a broadcaster change immediately without reconnecting", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const deliveries: Array<{ event: NormalizedStreamEvent; triggers: readonly EffectTrigger[] }> = [];
    const subscriptions = [{ sourceKey: "Twitch", eventTypes: ["RewardRedemption"] }];
    const service = runtime({
      client,
      active: registration({
        twitchBroadcasterId: "broadcaster-old",
        externalSubscriptions: subscriptions
      }),
      async ingestNormalizedEvent(event, triggers) {
        deliveries.push({ event, triggers });
        return { status: "accepted", event };
      }
    });
    await service.syncActiveRegistration();

    await service.replaceExternalSubscriptions(
      "provider-streamerbot",
      subscriptions,
      "broadcaster-new"
    );
    await client.emit({
      timeStamp: "2026-07-17T12:04:00.000Z",
      event: { source: "Twitch", type: "RewardRedemption" },
      data: {
        redemptionId: "redemption-1",
        user: { id: "viewer-1", name: "Viewer" },
        rewardId: "reward-1",
        rewardName: "Reward",
        createdAt: "2026-07-17T12:04:00.000Z"
      }
    });

    expect(deliveries[0]?.triggers).toContainEqual(
      expect.objectContaining({
        kind: "twitch-reward",
        broadcasterId: "broadcaster-new",
        rewardId: "reward-1"
      })
    );
  });

  it("rolls back to the actual runtime snapshot when a saved event stops being advertised", async () => {
    const client = new FakeClient({ Twitch: supportedEvents, OBS: ["MissingEvent"] });
    const deliveries: Array<{ event: NormalizedStreamEvent; triggers: readonly EffectTrigger[] }> = [];
    const staleSubscriptions = [{ sourceKey: "OBS", eventTypes: ["MissingEvent"] }];
    const service = runtime({
      client,
      active: registration({
        twitchBroadcasterId: "broadcaster-old",
        externalSubscriptions: staleSubscriptions
      }),
      async ingestNormalizedEvent(event, triggers) {
        deliveries.push({ event, triggers });
        return { status: "accepted", event };
      }
    });
    await service.syncActiveRegistration();
    client.events = { Twitch: supportedEvents, OBS: ["SceneChanged"] };

    const mutation = await service.replaceExternalSubscriptions(
      "provider-streamerbot",
      [],
      "broadcaster-new"
    );
    await mutation.rollback();
    await client.emit({
      timeStamp: "2026-07-17T12:04:00.000Z",
      event: { source: "Twitch", type: "RewardRedemption" },
      data: {
        redemptionId: "redemption-rollback",
        user: { id: "viewer-1", name: "Viewer" },
        rewardId: "reward-1",
        rewardName: "Reward",
        createdAt: "2026-07-17T12:04:00.000Z"
      }
    });

    expect(client.subscriptionBatches.at(-1)).toContainEqual({
      sourceKey: "OBS",
      eventTypes: ["MissingEvent"]
    });
    expect(deliveries[0]?.triggers).toContainEqual(
      expect.objectContaining({ kind: "twitch-reward", broadcasterId: "broadcaster-old" })
    );
  });

  it("replaces custom subscriptions without unsubscribing required Twitch intake", async () => {
    const client = new FakeClient({ Twitch: supportedEvents, OBS: ["SceneChanged", "RecordingStarted"] });
    const previous = [
      { sourceKey: "Twitch", eventTypes: ["RewardRedemption"] },
      { sourceKey: "OBS", eventTypes: ["SceneChanged"] }
    ];
    const service = runtime({ client, active: registration({ externalSubscriptions: previous }) });
    await service.syncActiveRegistration();

    await expect(service.getCatalog("provider-streamerbot")).resolves.toEqual(client.events);
    await service.replaceExternalSubscriptions("provider-streamerbot", [
      { sourceKey: "OBS", eventTypes: ["RecordingStarted"] }
    ], null);

    expect(client.unsubscriptions).toEqual([{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }]);
    expect(client.unsubscriptions.flatMap((selection) => selection.eventTypes)).not.toContain("RewardRedemption");
    expect(client.subscriptions.at(-1)).toEqual({ sourceKey: "OBS", eventTypes: ["RecordingStarted"] });
  });

  it("normalizes supported events and records unsupported events without forwarding raw payloads", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const ingested: NormalizedStreamEvent[] = [];
    const diagnostics: StreamerBotEventSourceDiagnostic[] = [];
    const service = runtime({
      client,
      active: registration(),
      async ingestNormalizedEvent(event) {
        ingested.push(event);
        return { status: "accepted", event };
      },
      onDiagnostic(entry) {
        diagnostics.push(entry);
      }
    });
    await service.syncActiveRegistration();

    await client.emit({
      timeStamp: "2026-07-17T12:04:00.000Z",
      event: { source: "Twitch", type: "Raid" },
      data: {
        user: { id: "user-raid", login: "raider", name: "Raider" },
        viewers: 42,
        createdAt: "2026-07-17T12:04:00.000Z"
      }
    });
    await client.emit({
      timeStamp: "2026-07-17T12:05:00.000Z",
      event: { source: "OBS", type: "SceneChanged" },
      data: { sceneName: "Live", password: "must-not-be-logged" }
    });

    expect(ingested).toHaveLength(1);
    expect(ingested[0]).toMatchObject({ type: "raid", ingestProvider: "streamerbot", amount: 42 });
    expect(diagnostics).toContainEqual({
      level: "info",
      message: "Unsupported Streamer.bot event was ignored",
      referenceId: "ref-1",
      source: "OBS",
      type: "SceneChanged"
    });
    expect(JSON.stringify(diagnostics)).not.toContain("must-not-be-logged");
  });

  it("reports malformed supported payloads with a reference ID while keeping the callback safe", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const diagnostics: StreamerBotEventSourceDiagnostic[] = [];
    const service = runtime({
      client,
      active: registration(),
      onDiagnostic(entry) {
        diagnostics.push(entry);
      }
    });
    await service.syncActiveRegistration();

    await expect(client.emit({
      timeStamp: "2026-07-17T12:04:00.000Z",
      event: { source: "Twitch", type: "Raid" },
      data: { viewers: 42 }
    })).resolves.toBeUndefined();

    expect(service.getStatus()).toMatchObject({ state: "connected", message: null, referenceId: null });
    expect(service.getWarnings()).toEqual({
      rejectedEventCount: 1,
      lastRejectedAt: "2026-07-17T12:00:00.000Z",
      lastRejectionReferenceId: "ref-1",
      missingEventTypes: []
    });
    expect(diagnostics).toEqual([expect.objectContaining({
      level: "error",
      message: "Streamer.bot Twitch.Raid payload was invalid",
      referenceId: "ref-1",
      source: "Twitch",
      type: "Raid",
      exception: expect.any(Error)
    })]);
  });

  it("counts a malformed event envelope as a rejected event and keeps live status on the connection", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const diagnostics: StreamerBotEventSourceDiagnostic[] = [];
    const service = runtime({ client, active: registration(), onDiagnostic: (entry) => { diagnostics.push(entry); } });
    await service.syncActiveRegistration();

    await client.emitInvalid({ source: "Twitch", type: "Raid" });

    expect(service.getStatus()).toMatchObject({ state: "connected", message: null, referenceId: null });
    expect(service.getWarnings()).toMatchObject({ rejectedEventCount: 1, lastRejectionReferenceId: "ref-1" });
    expect(diagnostics).toEqual([{
      level: "error",
      message: "Streamer.bot event envelope was invalid",
      referenceId: "ref-1",
      source: "Twitch",
      type: "Raid"
    }]);
  });

  it("counts an intake rejection under its reference without emitting a duplicate diagnostic", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const diagnostics: StreamerBotEventSourceDiagnostic[] = [];
    const service = runtime({
      client,
      active: registration(),
      ingestNormalizedEvent: async () => ({
        status: "rejected",
        message: "Normalized stream event ingestion failed",
        referenceId: "ref-ingestion-1"
      }),
      onDiagnostic(entry) {
        diagnostics.push(entry);
      }
    });
    await service.syncActiveRegistration();

    await client.emit({
      timeStamp: "2026-07-17T12:04:00.000Z",
      event: { source: "Twitch", type: "Raid" },
      data: {
        user: { id: "user-raid", login: "raider", name: "Raider" },
        viewers: 42,
        createdAt: "2026-07-17T12:04:00.000Z"
      }
    });

    expect(service.getStatus()).toMatchObject({ state: "connected", message: null, referenceId: null });
    expect(service.getWarnings()).toMatchObject({ rejectedEventCount: 1, lastRejectionReferenceId: "ref-ingestion-1" });
    expect(diagnostics).toEqual([]);
  });

  it("keeps counting rejected events after a later event is accepted, until Stream Jams connects it again", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    let reject = true;
    const service = runtime({
      client,
      active: registration(),
      ingestNormalizedEvent: async (event) => reject
        ? { status: "rejected", message: "Normalized stream event ingestion failed", referenceId: "ref-ingestion-1" }
        : { status: "accepted", event }
    });
    await service.syncActiveRegistration();

    await client.emit(validRaidEnvelope());
    reject = false;
    await client.emit(validRaidEnvelope());

    expect(service.getStatus()).toMatchObject({ state: "connected", message: null, referenceId: null });
    expect(service.getWarnings().rejectedEventCount).toBe(1);

    client.setStatus(status("reconnecting"));
    client.setStatus(status("connected"));
    expect(service.getWarnings().rejectedEventCount).toBe(1);

    service.disconnect();
    await service.syncActiveRegistration();
    expect(service.getWarnings()).toMatchObject({ rejectedEventCount: 0, lastRejectionReferenceId: null });
  });

  it("fails safely when a configured password cannot be loaded", async () => {
    const client = new FakeClient({ Twitch: ["Raid"] });
    const service = runtime({
      client,
      active: registration({ secretRef: { namespace: "streamerbot", accountId: "provider-streamerbot", name: "password" } }),
      getSecret: async () => null
    });

    await service.syncActiveRegistration();

    expect(client.connectInputs).toEqual([]);
    expect(service.getStatus()).toMatchObject({
      state: "error",
      message: "Streamer.bot password is unavailable",
      referenceId: "ref-1"
    });
  });

  it("subscribes only configured external events and publishes no Twitch events when forwarding is off", async () => {
    const client = new FakeClient({ Twitch: supportedEvents, OBS: ["SceneChanged"], General: ["Custom"] });
    const ingested: NormalizedStreamEvent[] = [];
    const triggers: EffectTrigger[][] = [];
    const service = runtime({
      client,
      active: registration({
        forwardTwitchEvents: false,
        externalSubscriptions: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }, { sourceKey: "Twitch", eventTypes: ["RewardRedemption"] }]
      }),
      consumerExternalEvents: [videoIdentity],
      async ingestNormalizedEvent(event) { ingested.push(event); return { status: "accepted", event }; },
      async ingestEffectTriggers(eventId, batch) { triggers.push([...batch]); return { status: "accepted", eventId }; }
    });

    await service.syncActiveRegistration();
    await client.emit(validRaidEnvelope());
    await client.emit({
      timeStamp: "2026-07-17T12:05:00.000Z",
      event: { source: "Twitch", type: "RewardRedemption" },
      data: { user: { id: "viewer-1", name: "Viewer" }, redemptionId: "redemption-1", rewardId: "reward-1", rewardName: "Hydrate" }
    });

    expect(client.subscriptionBatches).toEqual([[
      { sourceKey: "General", eventTypes: ["Custom"] },
      { sourceKey: "OBS", eventTypes: ["SceneChanged"] },
      { sourceKey: "Twitch", eventTypes: ["RewardRedemption"] }
    ]]);
    expect(service.getStatus()).toMatchObject({ state: "connected", subscribedEventTypes: [], missingEventTypes: [] });
    expect(ingested).toEqual([]);
    expect(triggers).toEqual([[expect.objectContaining({ kind: "streamerbot-event", sourceKey: "Twitch", eventType: "RewardRedemption" })]]);
  });

  it("connects without a Twitch category when forwarding is off", async () => {
    const client = new FakeClient({ OBS: ["SceneChanged"] });
    const service = runtime({ client, active: registration({ forwardTwitchEvents: false, externalSubscriptions: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }] }) });

    await service.syncActiveRegistration();

    expect(service.getStatus()).toMatchObject({ state: "connected", referenceId: null });
  });

  it("reconnects with the new subscriptions when forwarding changes", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const service = runtime({ client, active: registration() });
    await service.syncActiveRegistration();
    await service.syncActiveRegistration();
    expect(client.connectInputs).toHaveLength(1);

    service.setActive(registration({ forwardTwitchEvents: false }));
    await service.syncActiveRegistration();

    expect(client.disconnectCount).toBe(1);
    expect(client.connectInputs).toHaveLength(2);
    expect(client.subscriptionBatches.at(-1)).toEqual([]);
    expect(service.getStatus()).toMatchObject({ state: "connected", subscribedEventTypes: [] });
  });

  it("disconnects when Streamer.bot is not the active event source", async () => {
    const client = new FakeClient({ Twitch: ["Raid"] });
    const service = runtime({ client, active: registration() });
    await service.syncActiveRegistration();

    service.setActive(registration({ kind: "twitch" }));
    await service.syncActiveRegistration();

    expect(client.disconnectCount).toBe(1);
    expect(service.getStatus()).toMatchObject({ state: "idle", activeProviderId: null });
  });

  it("propagates the client's transport failure reference", async () => {
    const client = new FakeClient({ Twitch: supportedEvents });
    const service = runtime({ client, active: registration() });
    await service.syncActiveRegistration();

    client.setStatus({
      ...status("error"),
      message: "Streamer.bot WebSocket error",
      lastErrorAt: "2026-07-17T12:05:00.000Z",
      referenceId: "ref-client-transport"
    });

    expect(service.getStatus()).toMatchObject({
      state: "error",
      message: "Streamer.bot WebSocket error",
      lastErrorAt: "2026-07-17T12:05:00.000Z",
      referenceId: "ref-client-transport"
    });
  });
});

class FakeClient implements StreamerBotEventSourceClient {
  readonly connectInputs: StreamerBotConnectionInput[] = [];
  readonly subscriptions: StreamerBotSubscriptionSelection[] = [];
  readonly subscriptionBatches: StreamerBotSubscriptionSelection[][] = [];
  readonly unsubscriptions: StreamerBotSubscriptionSelection[] = [];
  disconnectCount = 0;
  #status = status("idle");
  #onEvent: (envelope: StreamerBotEventEnvelope) => void | Promise<void> = () => {};

  constructor(public events: Record<string, readonly string[]>) {}

  #onInvalidEvent: (event: StreamerBotInvalidEvent) => void | Promise<void> = () => {};

  setEventHandler(
    onEvent: (envelope: StreamerBotEventEnvelope) => void | Promise<void>,
    onInvalidEvent: (event: StreamerBotInvalidEvent) => void | Promise<void>
  ) {
    this.#onEvent = onEvent;
    this.#onInvalidEvent = onInvalidEvent;
  }

  async emitInvalid(event: StreamerBotInvalidEvent): Promise<void> {
    await this.#onInvalidEvent(event);
  }

  setStatus(next: StreamerBotClientStatus): void {
    this.#status = next;
  }

  connect(input: StreamerBotConnectionInput): void {
    this.connectInputs.push(input);
    this.#status = status("connected");
  }

  disconnect(): void {
    this.disconnectCount += 1;
    this.#status = status("idle");
  }

  getStatus(): StreamerBotClientStatus {
    return this.#status;
  }

  async getEvents(): Promise<Record<string, readonly string[]>> {
    return this.events;
  }

  async subscribe(selections: readonly StreamerBotSubscriptionSelection[]): Promise<void> {
    this.subscriptionBatches.push(selections.map((selection) => ({
      sourceKey: selection.sourceKey,
      eventTypes: [...selection.eventTypes]
    })));
    this.subscriptions.push(...selections);
  }

  async unsubscribe(selections: readonly StreamerBotSubscriptionSelection[]): Promise<void> {
    this.unsubscriptions.push(...selections);
  }

  async emit(envelope: StreamerBotEventEnvelope): Promise<void> {
    await this.#onEvent(envelope);
  }
}

function runtime(options: {
  readonly client: FakeClient;
  readonly active: ProviderRegistrationRecord | null;
  readonly getSecret?: (ref: SecretRef) => Promise<string | null>;
  readonly ingestNormalizedEvent?: (event: NormalizedStreamEvent, triggers: readonly EffectTrigger[]) => Promise<
    | { readonly status: "accepted"; readonly event: NormalizedStreamEvent }
    | { readonly status: "duplicate"; readonly messageId: string }
    | { readonly status: "rejected"; readonly message: string; readonly referenceId: string }
  >;
  readonly ingestEffectTriggers?: (eventId: string, triggers: readonly EffectTrigger[], payload?: unknown) => Promise<
    | { readonly status: "accepted"; readonly eventId: string }
    | { readonly status: "duplicate"; readonly messageId: string }
    | { readonly status: "rejected"; readonly message: string; readonly referenceId: string }
  >;
  readonly onDiagnostic?: (entry: StreamerBotEventSourceDiagnostic) => void | Promise<void>;
  readonly consumerExternalEvents?: readonly ExternalEventIdentity[];
}) {
  let active = options.active;
  let reference = 0;
  const ingestNormalizedEvent = options.ingestNormalizedEvent ?? (async (event) => ({ status: "accepted" as const, event }));
  const ingestEffectTriggers = options.ingestEffectTriggers ?? (async (eventId) => ({ status: "accepted" as const, eventId }));
  const service = new StreamerBotEventSource({
    repository: { findActiveByKind: async (kind) => active?.provider.kind === kind ? active : null },
    secretStore: { getSecret: options.getSecret ?? (async () => null) },
    createClient(onEvent, onInvalidEvent) {
      options.client.setEventHandler(onEvent, onInvalidEvent);
      return options.client;
    },
    intake: {
      run: (work) => work({
        ingestNormalizedEvent: (event, triggers) => ingestNormalizedEvent(event as NormalizedStreamEvent, triggers ?? []),
        ingestEffectTriggers: (eventId, triggers, payload) => ingestEffectTriggers(eventId, triggers as readonly EffectTrigger[], payload),
        reject: async () => { throw new Error("Streamer.bot does not reject through intake directly"); }
      })
    },
    generateReferenceId: () => `ref-${++reference}`,
    consumerExternalEvents: options.consumerExternalEvents,
    onDiagnostic: options.onDiagnostic,
    now: () => new Date("2026-07-17T12:00:00.000Z"),
    sleep: async () => {},
    connectionTimeoutMs: 100,
    pollIntervalMs: 10
  });
  return Object.assign(service, {
    setActive(next: ProviderRegistrationRecord | null) {
      active = next;
    }
  });
}

const videoIdentity = { providerKind: "streamerbot", sourceKey: "General", eventType: "Custom" } as const;

function registration(options: {
  readonly kind?: "streamerbot" | "twitch";
  readonly secretRef?: SecretRef | null;
  readonly twitchBroadcasterId?: string | null;
  readonly externalSubscriptions?: readonly StreamerBotSubscriptionSelection[];
  readonly forwardTwitchEvents?: boolean;
} = {}): ProviderRegistrationRecord {
  const kind = options.kind ?? "streamerbot";
  return {
    provider: {
      id: kind === "streamerbot" ? "provider-streamerbot" : "provider-twitch",
      name: kind === "streamerbot" ? "Studio Streamer.bot" : "Main Twitch",
      kind,
      capability: "event-source",
      active: true,
      connectionState: "connected",
      intakeState: "active",
      validatedAt: "2026-07-17T11:00:00.000Z",
      error: null,
      usedByAlertCount: 1
    },
    configuration: kind === "streamerbot"
      ? {
          protocol: "ws",
          host: "127.0.0.1",
          port: 8080,
          endpoint: "/",
          allowUnauthenticatedLocalConnection: true,
          twitchBroadcasterId: options.twitchBroadcasterId ?? null,
          externalSubscriptions: options.externalSubscriptions ?? [],
          ...(options.forwardTwitchEvents === undefined ? {} : { forwardTwitchEvents: options.forwardTwitchEvents })
        }
      : {},
    availableVoices: [],
    secretRef: options.secretRef ?? null,
    ttsSafety: null,
    createdAt: "2026-07-17T11:00:00.000Z",
    updatedAt: "2026-07-17T11:00:00.000Z"
  };
}

function status(state: StreamerBotClientStatus["state"]): StreamerBotClientStatus {
  return {
    state,
    url: state === "idle" ? null : "ws://127.0.0.1:8080/",
    message: null,
    connectedAt: state === "connected" ? "2026-07-17T12:00:00.000Z" : null,
    lastMessageAt: state === "connected" ? "2026-07-17T12:00:00.000Z" : null,
    lastErrorAt: null,
    instance: state === "connected" ? { version: "1.0" } : null,
    subscriptionSourceKeys: [],
    pendingRequestCount: 0,
    referenceId: null
  };
}

const supportedEvents = [
  "Follow", "Sub", "ReSub", "Cheer", "Raid", "RewardRedemption",
  "GiftSub", "GiftBomb",
  "HypeTrainStart", "HypeTrainUpdate", "HypeTrainEnd",
  "PollCreated", "PollUpdated", "PollCompleted", "PollArchived", "PollTerminated",
  "PredictionCreated", "PredictionUpdated", "PredictionLocked", "PredictionCompleted", "PredictionCanceled",
  "StreamOnline", "StreamOffline"
] as const;

function validRaidEnvelope(): StreamerBotEventEnvelope {
  return {
    timeStamp: "2026-07-17T12:04:00.000Z",
    event: { source: "Twitch", type: "Raid" },
    data: {
      user: { id: "user-raid", login: "raider", name: "Raider" },
      viewers: 42,
      createdAt: "2026-07-17T12:04:00.000Z"
    }
  };
}
