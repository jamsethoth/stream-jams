import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  StreamerBotProtocolError,
  parseEventsMap,
  type StreamerBotEventEnvelope,
  type StreamerBotInvalidEvent,
  type StreamerBotSocket,
  StreamerBotClient
} from "./streamerbot-client.js";

describe("StreamerBotClient", () => {
  it.each(["stop", "replace"])("ignores late Authenticate success across %s", async mode => {
    const harness = createClientHarness({ requestIds: ["old-auth", "new-auth"] });
    harness.client.connect({ password: "required" });
    await harness.sockets[0]?.emitMessage(authHello("salt", "challenge"));
    const old = harness.sockets[0];
    if (mode === "stop") harness.client.disconnect();
    else harness.client.connect({ password: "required" });
    await old?.emitMessage({ id: "old-auth", status: "ok" });
    await old?.emitMessage({ timeStamp: "2026-06-08T12:00:00.000Z", event: { source: "Twitch", type: "Follow" }, data: { id: "stale" } });
    expect(harness.events).toEqual([]);
    expect(harness.client.getStatus().state).not.toBe("connected");
    if (mode === "replace") {
      await harness.sockets[1]?.emitMessage(authHello("new-salt", "new-challenge"));
      await harness.sockets[1]?.emitMessage({ id: "new-auth", status: "ok" });
      expect(harness.client.getStatus().state).toBe("connected");
    }
  });

  it("revokes event readiness on socket errors and ignores replaced socket events", async () => {
    const harness = createConnectedClientHarness();
    const oldSocket = harness.sockets[0];
    const event = { timeStamp: "2026-06-08T12:00:00.000Z", event: { source: "Twitch", type: "Follow" }, data: {} };
    oldSocket?.emitError(new Error("socket failure"));
    await oldSocket?.emitMessage(event);
    harness.client.connect({ allowUnauthenticatedLocalConnection: true });
    await harness.sockets[1]?.emitMessage(hello());
    await oldSocket?.emitMessage(event);
    await harness.sockets[1]?.emitMessage(event);
    expect(harness.events).toHaveLength(1);
  });

  it("drops events before Hello, during authentication, and after duplicate Hello failure", async () => {
    const harness = createClientHarness({ requestIds: ["auth-1"] });
    harness.client.connect({ password: "secret", allowUnauthenticatedLocalConnection: true });
    const event = { timeStamp: "2026-06-08T12:00:00.000Z", event: { source: "Twitch", type: "Follow" }, data: {} };
    await harness.sockets[0]?.emitMessage(event);
    await harness.sockets[0]?.emitMessage(authHello("salt", "challenge"));
    await harness.sockets[0]?.emitMessage(event);
    await harness.sockets[0]?.emitMessage(hello());
    await harness.sockets[0]?.emitMessage({ id: "auth-1", status: "ok" });
    await harness.sockets[0]?.emitMessage(event);
    expect(harness.events).toEqual([]);
    expect(harness.client.getStatus().state).not.toBe("connected");
  });

  it("requires explicit consent and rejects password authentication downgrade", async () => {
    for (const input of [{}, { password: "secret", allowUnauthenticatedLocalConnection: true }]) {
      const harness = createClientHarness();
      harness.client.connect(input);
      await harness.sockets[0]?.emitMessage(hello());
      expect(harness.client.getStatus().state).toBe("error");
    }
  });

  it("builds default and custom WebSocket URLs while reporting idle and connecting status", () => {
    const harness = createClientHarness();

    expect(harness.client.getStatus()).toEqual({
      state: "idle",
      url: null,
      message: null,
      connectedAt: null,
      lastMessageAt: null,
      lastErrorAt: null,
      instance: null,
      subscriptionSourceKeys: [],
      pendingRequestCount: 0,
      referenceId: null
    });

    harness.client.connect({ allowUnauthenticatedLocalConnection: true });

    expect(harness.openedUrls).toEqual(["ws://127.0.0.1:8080/"]);
    expect(harness.client.getStatus()).toMatchObject({
      state: "connecting",
      url: "ws://127.0.0.1:8080/"
    });

    const customHarness = createClientHarness();
    customHarness.client.connect({
      protocol: "wss",
      host: "localhost",
      port: 8090,
      endpoint: "/ws"
    });

    expect(customHarness.openedUrls).toEqual(["wss://127.0.0.1:8090/ws"]);

    const normalizedHarness = createClientHarness();
    normalizedHarness.client.connect({ endpoint: "/ws" });

    expect(normalizedHarness.openedUrls).toEqual(["ws://127.0.0.1:8080/ws"]);
  });

  it("connects from a valid Hello without authentication and sends no Authenticate request", async () => {
    const harness = createClientHarness();

    harness.client.connect({ allowUnauthenticatedLocalConnection: true });
    await harness.sockets[0]?.emitMessage(hello({ name: "Local Bot", version: "1.2.3" }));

    expect(harness.sockets[0]?.sent).toEqual([]);
    expect(harness.client.getStatus()).toMatchObject({
      state: "connected",
      instance: { name: "Local Bot", version: "1.2.3" },
      connectedAt: "2026-06-08T12:00:00.000Z",
      lastMessageAt: "2026-06-08T12:00:00.000Z"
    });
  });

  it("authenticates Hello challenges and waits for a successful auth response before connecting", async () => {
    const harness = createClientHarness({ requestIds: ["auth-1"] });

    harness.client.connect({ password: "super-secret" });
    await harness.sockets[0]?.emitMessage(authHello("salt-value", "challenge-value"));

    expect(harness.client.getStatus()).toMatchObject({ state: "connecting" });
    expect(harness.sockets[0]?.sent).toEqual([
      {
        request: "Authenticate",
        id: "auth-1",
        authentication: expectedAuthentication("super-secret", "salt-value", "challenge-value")
      }
    ]);

    await harness.sockets[0]?.emitMessage(okResponse("auth-1", "Authenticate"));

    expect(harness.client.getStatus()).toMatchObject({
      state: "connected",
      instance: { name: "Local Bot" }
    });
  });

  it("fails authentication safely for missing passwords, auth errors, and malformed Hello payloads", async () => {
    const missingPassword = createClientHarness();
    missingPassword.client.connect({ allowUnauthenticatedLocalConnection: true });

    await missingPassword.sockets[0]?.emitMessage(authHello("salt-value", "challenge-value"));

    expect(missingPassword.sockets[0]?.sent).toEqual([]);
    expect(missingPassword.sockets[0]?.closeCount).toBe(1);
    expectSafeStatus(missingPassword.client.getStatus(), ["salt-value", "challenge-value"]);
    expect(missingPassword.client.getStatus()).toMatchObject({
      state: "error",
      message: "Streamer.bot authentication requires a configured password"
    });

    const authError = createClientHarness({ requestIds: ["auth-1"] });
    authError.client.connect({ password: "super-secret" });
    await authError.sockets[0]?.emitMessage(authHello("salt-value", "challenge-value"));
    await authError.sockets[0]?.emitMessage({
      id: "auth-1",
      request: "Authenticate",
      status: "error",
      error: "super-secret should not leak"
    });

    expect(authError.sockets[0]?.closeCount).toBe(1);
    expectSafeStatus(authError.client.getStatus(), ["super-secret", "salt-value", "challenge-value"]);
    expect(authError.client.getStatus()).toMatchObject({
      state: "error",
      pendingRequestCount: 0
    });

    const malformedHello = createClientHarness();
    malformedHello.client.connect({ allowUnauthenticatedLocalConnection: true });
    await malformedHello.sockets[0]?.emitMessage({
      request: "Hello",
      authentication: { salt: "salt-value" }
    });

    expect(malformedHello.client.getStatus()).toMatchObject({
      state: "error",
      message: "Streamer.bot Hello message was invalid"
    });
  });

  it("correlates GetInfo and rejects invalid info responses", async () => {
    const harness = createConnectedClientHarness({ requestIds: ["info-1"] });

    const info = harness.client.getInfo();

    expect(harness.sockets[0]?.sent).toEqual([{ request: "GetInfo", id: "info-1" }]);

    await harness.sockets[0]?.emitMessage({
      id: "info-1",
      request: "GetInfo",
      status: "ok",
      info: { name: "Local Bot", version: "1.2.3" }
    });

    await expect(info).resolves.toEqual({ name: "Local Bot", version: "1.2.3" });

    const invalid = createConnectedClientHarness({ requestIds: ["info-1"] });
    const invalidInfo = invalid.client.getInfo();

    await invalid.sockets[0]?.emitMessage(okResponse("info-1", "GetInfo"));

    await expect(invalidInfo).rejects.toBeInstanceOf(StreamerBotProtocolError);
    expect(invalid.client.getStatus()).toMatchObject({
      state: "error",
      pendingRequestCount: 0
    });
  });

  it("returns a source advertising more than 100 event types unchanged", async () => {
    const harness = createConnectedClientHarness({ requestIds: ["events-1"] });
    const availableEvents = { Twitch: Array.from({ length: 139 }, (_, index) => `Event${index}`) };

    const events = harness.client.getEvents();
    await harness.sockets[0]?.emitMessage({
      id: "events-1",
      request: "GetEvents",
      status: "ok",
      events: availableEvents
    });

    await expect(events).resolves.toEqual(availableEvents);
  });

  it("rejects a GetEvents catalog over the shared bounds before reading any event type", async () => {
    const types = (count: number) => Array.from({ length: count }, (_, index) => `Event${index}`);
    const atBound = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`Source${index}`, types(index === 0 ? 500 : 1)]));
    expect(parseEventsMap(atBound)).toEqual(atBound);

    let reads = 0;
    const counted = <T extends object>(target: T): T => new Proxy(target, {
      get(object, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads += 1;
        return Reflect.get(object, key, receiver) as unknown;
      }
    });
    const tooManyTypes = { Twitch: counted(types(501)) };
    const tooManySources = counted(Object.fromEntries(Array.from({ length: 101 }, (_, index) => [String(index), ["Follow"]])));

    expect(() => parseEventsMap(tooManyTypes)).toThrow("Streamer.bot events response exceeded the catalog bounds");
    expect(() => parseEventsMap(tooManySources)).toThrow("Streamer.bot events response exceeded the catalog bounds");
    expect(reads).toBe(0);

    const harness = createConnectedClientHarness({ requestIds: ["events-1"] });
    const events = harness.client.getEvents();
    await harness.sockets[0]?.emitMessage({ id: "events-1", request: "GetEvents", status: "ok", events: { Twitch: types(501) } });
    await expect(events).rejects.toThrow("Streamer.bot events response exceeded the catalog bounds");
    expect(harness.client.getStatus()).toMatchObject({ state: "error", message: "Streamer.bot response was invalid", pendingRequestCount: 0 });
  });

  it.each([
    ["a control character in an event type", { Twitch: ["Follow\u0007"] }],
    ["a control character in a source key", { "Twi\u001btch": ["Follow"] }],
    ["an identity over 120 characters", { Twitch: ["F".repeat(121)] }],
    ["a non-string event type", { Twitch: [7] }],
    ["an array in place of the map", [["Twitch", ["Follow"]]]],
    ["a trailing control character the shared schema would trim", { Twitch: ["Follow\t"] }],
    ["a leading control character in a source key", { "\nTwitch": ["Follow"] }],
    ["surrounding spaces that would merge two sources", { " Twitch": ["Follow"], Twitch: ["Cheer"] }],
    ["a JSON __proto__ source with invalid event types", JSON.parse('{"Twitch":["Follow"],"__proto__":[7]}') as unknown],
    ["a JSON __proto__ source with valid event types", JSON.parse('{"__proto__":["Follow"]}') as unknown]
  ])("refuses a GetEvents catalog with %s as an invalid protocol response", async (_case, events) => {
    expect(() => parseEventsMap(events)).toThrow(StreamerBotProtocolError);
    expect(() => parseEventsMap(events)).toThrow("Streamer.bot events response was invalid");

    const harness = createConnectedClientHarness({ requestIds: ["events-1"] });
    const pending = harness.client.getEvents();
    await harness.sockets[0]?.emitMessage({ id: "events-1", request: "GetEvents", status: "ok", events });
    await expect(pending).rejects.toThrow("Streamer.bot events response was invalid");
    expect(harness.client.getStatus()).toMatchObject({ state: "error", pendingRequestCount: 0 });
  });

  it("accepts a source that advertises no event types", () => {
    expect(parseEventsMap({ Twitch: ["Follow"], Custom: [] })).toEqual({ Twitch: ["Follow"], Custom: [] });
  });

  it("reports an over-bound catalog as over bounds even when its identities are also invalid", () => {
    const overBoundAndInvalid = { "Bad\u0000": Array.from({ length: 501 }, () => "\u0007") };

    expect(() => parseEventsMap(overBoundAndInvalid)).toThrow("Streamer.bot events response exceeded the catalog bounds");
  });

  it("gets events and preserves category key casing", async () => {
    const harness = createConnectedClientHarness({ requestIds: ["events-1"] });
    const availableEvents = {
      Twitch: ["Follow", "Cheer"],
      "streamerbot:CustomSource": ["CustomEvent"]
    };

    const events = harness.client.getEvents();

    expect(harness.sockets[0]?.sent).toEqual([{ request: "GetEvents", id: "events-1" }]);

    await harness.sockets[0]?.emitMessage({
      id: "events-1",
      request: "GetEvents",
      status: "ok",
      events: availableEvents
    });

    await expect(events).resolves.toEqual(availableEvents);
  });

  it("subscribes and unsubscribes selected category keys without exposing action APIs", async () => {
    const harness = createConnectedClientHarness({ requestIds: ["subscribe-1", "unsubscribe-1"] });

    const subscribe = harness.client.subscribe([
      {
        sourceKey: "Twitch",
        eventTypes: ["Follow", "Cheer"]
      }
    ]);

    expect(harness.sockets[0]?.sent.at(-1)).toEqual({
      request: "Subscribe",
      id: "subscribe-1",
      events: { Twitch: ["Follow", "Cheer"] }
    });

    await harness.sockets[0]?.emitMessage(okResponse("subscribe-1", "Subscribe"));
    await expect(subscribe).resolves.toBeUndefined();
    expect(harness.client.getStatus()).toMatchObject({
      subscriptionSourceKeys: ["Twitch"]
    });

    const unsubscribe = harness.client.unsubscribe([
      {
        sourceKey: "Twitch",
        eventTypes: ["Follow", "Cheer"]
      }
    ]);

    expect(harness.sockets[0]?.sent.at(-1)).toEqual({
      request: "UnSubscribe",
      id: "unsubscribe-1",
      events: { Twitch: ["Follow", "Cheer"] }
    });

    await harness.sockets[0]?.emitMessage(okResponse("unsubscribe-1", "UnSubscribe"));
    await expect(unsubscribe).resolves.toBeUndefined();
    expect(harness.client.getStatus()).toMatchObject({
      subscriptionSourceKeys: []
    });

    const exposed = harness.client as unknown as Record<string, unknown>;
    expect(exposed.DoAction).toBeUndefined();
    expect(exposed.doAction).toBeUndefined();
    expect(exposed.SendMessage).toBeUndefined();
    expect(exposed.executeCodeTrigger).toBeUndefined();
    expect(exposed.setGlobal).toBeUndefined();
  });

  it("resolves only the pending request with the matching response ID", async () => {
    const harness = createConnectedClientHarness({ requestIds: ["info-1", "events-1"] });
    const info = harness.client.getInfo();
    const events = harness.client.getEvents();
    let infoSettled = false;
    void info.then(
      () => {
        infoSettled = true;
      },
      () => {
        infoSettled = true;
      }
    );

    await harness.sockets[0]?.emitMessage({
      id: "events-1",
      request: "GetEvents",
      status: "ok",
      events: { Twitch: ["Follow"] }
    });
    await Promise.resolve();

    await expect(events).resolves.toEqual({ Twitch: ["Follow"] });
    expect(infoSettled).toBe(false);

    await harness.sockets[0]?.emitMessage({
      id: "info-1",
      request: "GetInfo",
      status: "ok",
      info: { name: "Local Bot" }
    });

    await expect(info).resolves.toEqual({ name: "Local Bot" });
  });

  it("rejects error, unknown, and malformed responses with safe status messages", async () => {
    const errorResponse = createConnectedClientHarness({ requestIds: ["info-1"] });
    const info = errorResponse.client.getInfo();

    await errorResponse.sockets[0]?.emitMessage({
      id: "info-1",
      request: "GetInfo",
      status: "error",
      error: "super-secret should not leak"
    });

    await expect(info).rejects.toBeInstanceOf(StreamerBotProtocolError);
    expectSafeStatus(errorResponse.client.getStatus(), ["super-secret should not leak"]);
    expect(errorResponse.client.getStatus()).toMatchObject({ state: "error" });

    const unknown = createConnectedClientHarness({ requestIds: ["info-1"] });
    const pendingInfo = unknown.client.getInfo();

    await unknown.sockets[0]?.emitMessage({
      id: "unknown-id",
      request: "GetInfo",
      status: "ok",
      info: { name: "Wrong Bot" }
    });

    expect(unknown.client.getStatus()).toMatchObject({
      state: "degraded",
      pendingRequestCount: 1
    });

    await unknown.sockets[0]?.emitMessage({
      id: "info-1",
      request: "GetInfo",
      status: "ok",
      info: { name: "Local Bot" }
    });

    await expect(pendingInfo).resolves.toEqual({ name: "Local Bot" });

    const malformed = createConnectedClientHarness({ requestIds: ["info-1"] });
    const malformedInfo = malformed.client.getInfo();

    await malformed.sockets[0]?.emitMessage({
      id: "info-1",
      request: "GetInfo",
      info: { name: "Local Bot" }
    });

    await expect(malformedInfo).rejects.toBeInstanceOf(StreamerBotProtocolError);
    expect(malformed.client.getStatus()).toMatchObject({
      state: "error",
      pendingRequestCount: 0
    });
  });

  it("rejects timed out requests and cleans up pending state", async () => {
    const harness = createConnectedClientHarness({
      requestIds: ["info-1"],
      requestTimeoutMs: 25
    });
    const info = harness.client.getInfo();

    expect(harness.scheduled.map((item) => item.delayMs)).toEqual([25]);

    harness.runNextScheduled();

    await expect(info).rejects.toBeInstanceOf(StreamerBotProtocolError);
    expect(harness.client.getStatus()).toMatchObject({
      state: "error",
      pendingRequestCount: 0
    });
  });

  it("rejects all pending requests on socket close and socket error", async () => {
    const closeHarness = createConnectedClientHarness({ requestIds: ["info-1", "events-1"] });
    const closeInfo = closeHarness.client.getInfo();
    const closeEvents = closeHarness.client.getEvents();
    const closeInfoExpectation = expect(closeInfo).rejects.toThrow("Streamer.bot connection closed");
    const closeEventsExpectation = expect(closeEvents).rejects.toThrow("Streamer.bot connection closed");

    closeHarness.sockets[0]?.emitClose({ reason: "network lost" });

    await closeInfoExpectation;
    await closeEventsExpectation;
    expect(closeHarness.client.getStatus()).toMatchObject({
      state: "reconnecting",
      pendingRequestCount: 0,
      message: "Streamer.bot connection closed",
      referenceId: "ref-1"
    });
    expect(closeHarness.diagnostics).toEqual([{
      level: "error",
      message: "Streamer.bot connection closed",
      referenceId: "ref-1"
    }]);

    const errorHarness = createConnectedClientHarness({ requestIds: ["info-1", "events-1"] });
    const errorInfo = errorHarness.client.getInfo();
    const errorEvents = errorHarness.client.getEvents();
    const errorInfoExpectation = expect(errorInfo).rejects.toThrow("Streamer.bot WebSocket error");
    const errorEventsExpectation = expect(errorEvents).rejects.toThrow("Streamer.bot WebSocket error");

    const socketError = new Error("super-secret should not leak");
    errorHarness.sockets[0]?.emitError(socketError);

    await errorInfoExpectation;
    await errorEventsExpectation;
    expectSafeStatus(errorHarness.client.getStatus(), ["super-secret should not leak"]);
    expect(errorHarness.client.getStatus()).toMatchObject({
      state: "error",
      pendingRequestCount: 0,
      message: "Streamer.bot WebSocket error",
      referenceId: "ref-1"
    });
    expect(errorHarness.diagnostics).toEqual([{
      level: "error",
      message: "Streamer.bot WebSocket error",
      referenceId: "ref-1",
      exception: socketError
    }]);

    errorHarness.sockets[0]?.emitClose();
    expect(errorHarness.client.getStatus()).toMatchObject({
      state: "reconnecting",
      message: "Streamer.bot WebSocket error",
      referenceId: "ref-1"
    });
    expect(errorHarness.diagnostics).toHaveLength(1);
  });

  it("forwards valid event envelopes without requiring known source/type pairs", async () => {
    const harness = createConnectedClientHarness();
    const envelope = eventEnvelope({
      timeStamp: "2026-06-08T12:05:00.000Z",
      event: {
        source: "Twitch",
        type: "Follow"
      },
      data: {
        userName: "jam"
      }
    });

    await harness.sockets[0]?.emitMessage(envelope);

    expect(harness.events).toEqual([envelope]);
    expect(harness.client.getStatus()).toMatchObject({
      lastMessageAt: "2026-06-08T12:05:00.000Z"
    });

    const unknown = eventEnvelope({
      event: {
        source: "UnknownPlugin",
        type: "SomeNewEvent"
      },
      data: {
        raw: true
      }
    });

    await harness.sockets[0]?.emitMessage(unknown);

    expect(harness.events.at(-1)).toEqual(unknown);
  });

  it("rejects malformed JSON safely", async () => {
    const harness = createConnectedClientHarness();

    await harness.sockets[0]?.emitRawMessage("{");

    expect(harness.events).toEqual([]);
    expect(harness.client.getStatus()).toMatchObject({
      state: "degraded",
      message: "Streamer.bot message was invalid JSON"
    });
  });

  it("passes a malformed event envelope on as an invalid event without changing the connection status", async () => {
    const harness = createConnectedClientHarness();
    const before = harness.client.getStatus();

    await harness.sockets[0]?.emitMessage({
      timeStamp: "2026-06-08T12:05:00.000Z",
      event: {
        source: "Twitch"
      },
      data: {
        secret: "super-secret should not leak"
      }
    });
    await harness.sockets[0]?.emitMessage({
      timeStamp: "2026-06-08T12:05:01.000Z",
      event: { source: "Twitch", type: "Raid" }
    });

    expect(harness.events).toEqual([]);
    expect(harness.invalidEvents).toEqual([
      { source: "Twitch", type: null },
      { source: "Twitch", type: "Raid" }
    ]);
    expect(JSON.stringify(harness.invalidEvents)).not.toContain("super-secret");
    expect(harness.client.getStatus()).toMatchObject({
      state: "connected",
      message: before.message,
      referenceId: before.referenceId
    });
  });

  it("schedules reconnects with a bounded backoff after unexpected closes", async () => {
    const harness = createConnectedClientHarness({ backoffMs: [10, 20] });

    harness.sockets[0]?.emitClose({ reason: "network lost" });

    expect(harness.client.getStatus()).toMatchObject({
      state: "reconnecting",
      message: "Streamer.bot connection closed"
    });
    expect(harness.scheduled.map((item) => item.delayMs)).toEqual([10]);

    harness.runNextScheduled();
    expect(harness.openedUrls).toHaveLength(2);
    await harness.sockets[1]?.emitMessage(hello());
    expect(harness.client.getStatus()).toMatchObject({
      state: "connected",
      lastErrorAt: null,
      message: null,
      referenceId: null
    });

    harness.sockets[1]?.emitClose({ reason: "still lost" });
    harness.runNextScheduled();
    harness.sockets[2]?.emitClose({ reason: "still lost" });

    expect(harness.scheduled.map((item) => item.delayMs)).toEqual([10, 10, 20]);
  });

  it("resubscribes stored selections after reconnect", async () => {
    const harness = createConnectedClientHarness({
      requestIds: ["subscribe-1", "resubscribe-1"],
      backoffMs: [10]
    });
    const subscribe = harness.client.subscribe([
      {
        sourceKey: "Twitch",
        eventTypes: ["Follow", "Cheer"]
      }
    ]);
    await harness.sockets[0]?.emitMessage(okResponse("subscribe-1", "Subscribe"));
    await subscribe;

    harness.sockets[0]?.emitClose({ reason: "network lost" });
    harness.runNextScheduled();
    await harness.sockets[1]?.emitMessage(hello());

    expect(harness.sockets[1]?.sent).toEqual([
      {
        request: "Subscribe",
        id: "resubscribe-1",
        events: { Twitch: ["Follow", "Cheer"] }
      }
    ]);
  });

  it("ignores stale socket messages after a newer socket is opened", async () => {
    const harness = createConnectedClientHarness({ backoffMs: [10] });

    harness.sockets[0]?.emitClose({ reason: "network lost" });
    harness.runNextScheduled();
    await harness.sockets[0]?.emitMessage(hello({ name: "Stale Bot" }));
    await harness.sockets[0]?.emitMessage(eventEnvelope());

    expect(harness.client.getStatus()).toMatchObject({
      state: "connecting",
      instance: { name: "Local Bot" }
    });
    expect(harness.events).toEqual([]);

    await harness.sockets[1]?.emitMessage(hello({ name: "Current Bot" }));

    expect(harness.client.getStatus()).toMatchObject({
      state: "connected",
      instance: { name: "Current Bot" }
    });
  });
});

interface HarnessOptions {
  readonly requestIds?: readonly string[] | undefined;
  readonly requestTimeoutMs?: number | undefined;
  readonly backoffMs?: readonly number[] | undefined;
}

function createConnectedClientHarness(options: HarnessOptions = {}) {
  const harness = createClientHarness(options);
  harness.client.connect({ allowUnauthenticatedLocalConnection: true });
  harness.sockets[0]?.emitMessageSync(hello());
  return harness;
}

function createClientHarness(options: HarnessOptions = {}) {
  const sockets: FakeSocket[] = [];
  const openedUrls: string[] = [];
  const scheduled: { readonly callback: () => void; readonly delayMs: number }[] = [];
  const scheduledQueue: { readonly callback: () => void; readonly delayMs: number }[] = [];
  const events: StreamerBotEventEnvelope[] = [];
  const invalidEvents: StreamerBotInvalidEvent[] = [];
  const diagnostics: Array<{ readonly level: "warn" | "error"; readonly message: string; readonly referenceId: string }> = [];
  const requestIds = options.requestIds ?? createRequestIds();
  let requestIdIndex = 0;
  let referenceId = 0;
  const client = new StreamerBotClient({
    socketFactory(url) {
      openedUrls.push(url);
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    requestIdGenerator() {
      const id = requestIds[requestIdIndex];
      requestIdIndex += 1;
      if (id === undefined) {
        throw new Error("Test request ID generator was exhausted");
      }
      return id;
    },
    onEvent(envelope) {
      events.push(envelope);
    },
    onInvalidEvent(event) {
      invalidEvents.push(event);
    },
    generateReferenceId: () => `ref-${++referenceId}`,
    onDiagnostic(entry) {
      diagnostics.push(entry);
    },
    now: () => new Date("2026-06-08T12:00:00.000Z"),
    schedule(callback, delayMs) {
      const item = { callback, delayMs };
      scheduled.push(item);
      scheduledQueue.push(item);
      return callback;
    },
    cancelScheduled(handle) {
      const index = scheduledQueue.findIndex((item) => item.callback === handle);
      if (index >= 0) {
        scheduledQueue.splice(index, 1);
      }
    },
    requestTimeoutMs: options.requestTimeoutMs,
    backoffMs: options.backoffMs
  });

  return {
    client,
    diagnostics,
    events,
    invalidEvents,
    openedUrls,
    runNextScheduled() {
      scheduledQueue.shift()?.callback();
    },
    scheduled,
    sockets
  };
}

function createRequestIds(): readonly string[] {
  return Array.from({ length: 50 }, (_, index) => "request-" + String(index + 1));
}

class FakeSocket implements StreamerBotSocket {
  closeCount = 0;
  readonly sent: unknown[] = [];
  readonly #listeners = {
    open: [] as (() => void | Promise<void>)[],
    message: [] as ((event: { readonly data: unknown }) => void | Promise<void>)[],
    close: [] as ((event: { readonly code?: number; readonly reason?: string }) => void | Promise<void>)[],
    error: [] as ((event: unknown) => void | Promise<void>)[]
  };

  addEventListener(event: "open", listener: () => void | Promise<void>): void;
  addEventListener(event: "message", listener: (event: { readonly data: unknown }) => void | Promise<void>): void;
  addEventListener(
    event: "close",
    listener: (event: { readonly code?: number; readonly reason?: string }) => void | Promise<void>
  ): void;
  addEventListener(event: "error", listener: (event: unknown) => void | Promise<void>): void;
  addEventListener(event: "open" | "message" | "close" | "error", listener: unknown): void {
    if (event === "open") {
      this.#listeners.open.push(listener as () => void | Promise<void>);
      return;
    }
    if (event === "message") {
      this.#listeners.message.push(listener as (event: { readonly data: unknown }) => void | Promise<void>);
      return;
    }
    if (event === "close") {
      this.#listeners.close.push(listener as (event: { readonly code?: number; readonly reason?: string }) => void | Promise<void>);
      return;
    }
    this.#listeners.error.push(listener as (event: unknown) => void | Promise<void>);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as unknown);
  }

  close(): void {
    this.closeCount += 1;
  }

  async emitMessage(message: unknown): Promise<void> {
    await this.emitRawMessage(JSON.stringify(message));
  }

  emitMessageSync(message: unknown): void {
    for (const listener of this.#listeners.message) {
      void listener({ data: JSON.stringify(message) });
    }
  }

  async emitRawMessage(data: string): Promise<void> {
    for (const listener of this.#listeners.message) {
      await listener({ data });
    }
  }

  emitClose(event: { readonly code?: number; readonly reason?: string } = {}): void {
    for (const listener of this.#listeners.close) {
      void listener(event);
    }
  }

  emitError(error: unknown): void {
    for (const listener of this.#listeners.error) {
      void listener(error);
    }
  }
}

function hello(info: Record<string, unknown> = { name: "Local Bot" }) {
  return {
    request: "Hello",
    info
  };
}

function authHello(salt: string, challenge: string) {
  return {
    request: "Hello",
    info: {
      name: "Local Bot"
    },
    authentication: {
      salt,
      challenge
    }
  };
}

function okResponse(id: string, request: string) {
  return {
    id,
    request,
    status: "ok"
  };
}

function eventEnvelope(overrides: Partial<StreamerBotEventEnvelope> = {}): StreamerBotEventEnvelope {
  return {
    timeStamp: "2026-06-08T12:05:00.000Z",
    event: {
      source: "Twitch",
      type: "Follow"
    },
    data: {
      userName: "jam"
    },
    ...overrides
  };
}

function expectedAuthentication(password: string, salt: string, challenge: string): string {
  const secret = sha256Base64(password + salt);
  return sha256Base64(secret + challenge);
}

function sha256Base64(value: string): string {
  // Mirrors Streamer.bot's mandated SHA-256/base64 challenge response; this is not password storage.
  // See docs/security/codeql-suppressions.md for the protocol reference and suppression rationale.
  // codeql[js/insufficient-password-hash]
  return createHash("sha256").update(value, "utf8").digest("base64");
}

function expectSafeStatus(status: unknown, forbiddenValues: readonly string[]): void {
  const serialized = JSON.stringify(status);
  for (const value of forbiddenValues) {
    expect(serialized).not.toContain(value);
  }
}
