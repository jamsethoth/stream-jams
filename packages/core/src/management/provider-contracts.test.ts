import { describe, expect, it } from "vitest";
import {
  evaluateProviderActivation,
  isStreamerBotSubscriptionAvailable,
  providerCapabilityForKind,
  providerRegistrationAttemptSchema,
  providerSetupInputSchema,
  streamerBotSubscriptionCatalogSchema,
  streamerBotForwardingUpdateInputSchema,
  streamerBotSubscriptionUpdateInputSchema
} from "./contracts.js";

describe("provider management contracts", () => {
  it("accepts a loopback Pear music source with default transport and rejects unsafe endpoints", () => {
    expect(providerSetupInputSchema.parse({ name: "Pear", kind: "pear-desktop", configuration: {} })).toEqual({
      name: "Pear", kind: "pear-desktop", configuration: { baseUrl: "http://127.0.0.1:26538", transport: "auto" }
    });
    expect(providerSetupInputSchema.safeParse({ name: "Pear", kind: "pear-desktop", configuration: { baseUrl: "http://127.2.3.4:26538", transport: "ws" } }).success).toBe(true);
    expect(providerSetupInputSchema.safeParse({ name: "Pear", kind: "pear-desktop", configuration: { baseUrl: "https://[::1]:26538", transport: "poll" } }).success).toBe(true);
    for (const baseUrl of ["http://192.168.1.2:26538", "http://127.0.0.1.example:26538", "http://user:pass@localhost:26538", "http://localhost:0", "http://localhost:26538/path", "http://localhost:26538?token=abc"]) {
      expect(providerSetupInputSchema.safeParse({ name: "Pear", kind: "pear-desktop", configuration: { baseUrl } }).success).toBe(false);
    }
    expect(providerCapabilityForKind("pear-desktop")).toBe("music-source");
    expect(providerSetupInputSchema.safeParse({ name: "Pear", kind: "pear-desktop", configuration: {}, credential: "raw-secret" }).success).toBe(false);
    expect(providerSetupInputSchema.parse({ name: "Pear", kind: "pear-desktop", configuration: {}, pairingAttemptId: "pair_opaque_123456" })).toMatchObject({ pairingAttemptId: "pair_opaque_123456" });
  });
  it.each([
    {
      name: "Main Twitch",
      kind: "twitch",
      configuration: {}
    },
    {
      name: "Local Streamer.bot",
      kind: "streamerbot",
      configuration: { protocol: "ws", host: "127.0.0.1", port: 8080, endpoint: "/" },
      credential: "secret"
    },
    {
      name: "Speaker.bot",
      kind: "speakerbot",
      configuration: { protocol: "ws", host: "127.0.0.1", port: 7680, endpoint: "/" }
    },
    {
      name: "Browser Speech",
      kind: "browser-speech",
      configuration: {}
    }
  ] as const)("accepts $kind provider setup", (input) => {
    expect(providerSetupInputSchema.parse(input)).toEqual(input.kind === "streamerbot"
      ? {
          ...input,
          configuration: {
            ...input.configuration,
            allowUnauthenticatedLocalConnection: false,
            externalSubscriptions: [],
            twitchBroadcasterId: null,
            forwardTwitchEvents: true
          }
        }
      : input);
  });

  it("validates Streamer.bot-only subscription and broadcaster configuration", () => {
    const input = {
      name: "Local Streamer.bot",
      kind: "streamerbot" as const,
      configuration: {
        protocol: "ws" as const,
        host: "127.0.0.1",
        port: 8080,
        endpoint: "/",
        twitchBroadcasterId: "broadcaster-1",
        externalSubscriptions: [
          { sourceKey: "OBS", eventTypes: ["SceneChanged"] },
          { sourceKey: "Custom", eventTypes: ["Jump", "Spin"] }
        ]
      }
    };

    expect(providerSetupInputSchema.parse(input)).toEqual({ ...input, configuration: { ...input.configuration, allowUnauthenticatedLocalConnection: false, forwardTwitchEvents: true } });
    expect(providerSetupInputSchema.parse({ ...input, configuration: { ...input.configuration, forwardTwitchEvents: false } }))
      .toMatchObject({ configuration: { forwardTwitchEvents: false } });
    expect(providerSetupInputSchema.safeParse({
      name: "Speaker.bot",
      kind: "speakerbot",
      configuration: input.configuration
    }).success).toBe(false);
  });

  it("rejects duplicate Streamer.bot subscription identities", () => {
    expect(providerSetupInputSchema.safeParse({
      name: "Local Streamer.bot",
      kind: "streamerbot",
      configuration: {
        protocol: "ws",
        host: "127.0.0.1",
        port: 8080,
        endpoint: "/",
        twitchBroadcasterId: null,
        externalSubscriptions: [
          { sourceKey: "OBS", eventTypes: ["SceneChanged", "SceneChanged"] }
        ]
      }
    }).success).toBe(false);
  });

  it("validates bounded Streamer.bot subscription catalog and update contracts", () => {
    expect(streamerBotSubscriptionUpdateInputSchema.parse({
      twitchBroadcasterId: "broadcaster-1",
      externalSubscriptions: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }]
    })).toEqual({
      twitchBroadcasterId: "broadcaster-1",
      externalSubscriptions: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }]
    });

    expect(streamerBotForwardingUpdateInputSchema.parse({ forwardTwitchEvents: false })).toEqual({ forwardTwitchEvents: false });
    expect(streamerBotForwardingUpdateInputSchema.safeParse({ forwardTwitchEvents: "no" }).success).toBe(false);
    expect(streamerBotForwardingUpdateInputSchema.safeParse({}).success).toBe(false);

    expect(streamerBotSubscriptionCatalogSchema.parse({
      providerId: "provider-streamerbot",
      forwardTwitchEvents: true,
      available: true,
      sources: [{ sourceKey: "OBS", eventTypes: ["SceneChanged", "RecordingStarted"] }],
      selected: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }],
      unavailableSelections: [],
      twitchBroadcasterId: "broadcaster-1"
    }).available).toBe(true);
  });

  it("bounds Streamer.bot event types per source at 500 in catalogs and selections", () => {
    const types = (count: number) => Array.from({ length: count }, (_, index) => `Event${index}`);
    const catalog = (count: number) => ({
      providerId: "provider-streamerbot",
      forwardTwitchEvents: true,
      available: true,
      sources: [{ sourceKey: "Twitch", eventTypes: types(count) }],
      selected: [{ sourceKey: "Twitch", eventTypes: types(count) }],
      unavailableSelections: [],
      twitchBroadcasterId: null
    });

    expect(streamerBotSubscriptionCatalogSchema.safeParse(catalog(139)).success).toBe(true);
    expect(streamerBotSubscriptionCatalogSchema.safeParse(catalog(500)).success).toBe(true);
    expect(streamerBotSubscriptionCatalogSchema.safeParse(catalog(501)).success).toBe(false);
    expect(streamerBotSubscriptionUpdateInputSchema.safeParse({
      twitchBroadcasterId: null,
      externalSubscriptions: [{ sourceKey: "Twitch", eventTypes: types(500) }]
    }).success).toBe(true);
    expect(streamerBotSubscriptionUpdateInputSchema.safeParse({
      twitchBroadcasterId: null,
      externalSubscriptions: [{ sourceKey: "Twitch", eventTypes: types(501) }]
    }).success).toBe(false);
  });

  it("requires a Streamer.bot subscription to be selected and currently advertised", () => {
    const catalog = streamerBotSubscriptionCatalogSchema.parse({
      providerId: "provider-streamerbot",
      forwardTwitchEvents: true,
      available: true,
      sources: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }],
      selected: [{ sourceKey: "OBS", eventTypes: ["SceneChanged", "MissingEvent"] }],
      unavailableSelections: [{ sourceKey: "OBS", eventTypes: ["MissingEvent"] }],
      twitchBroadcasterId: null
    });

    expect(isStreamerBotSubscriptionAvailable(catalog, "OBS", "SceneChanged")).toBe(true);
    expect(isStreamerBotSubscriptionAvailable(catalog, "OBS", "MissingEvent")).toBe(false);
    expect(isStreamerBotSubscriptionAvailable(catalog, "Custom", "SceneChanged")).toBe(false);
  });

  it("rejects provider-specific configuration on the wrong kind", () => {
    expect(
      providerSetupInputSchema.safeParse({
        name: "Broken Twitch",
        kind: "twitch",
        configuration: { host: "127.0.0.1" }
      }).success
    ).toBe(false);
  });

  it.each([
    ["twitch", "event-source"],
    ["streamerbot", "event-source"],
    ["speakerbot", "tts"],
    ["browser-speech", "tts"]
  ] as const)("maps %s to %s", (kind, capability) => {
    expect(providerCapabilityForKind(kind)).toBe(capability);
  });

  it("represents failed validation without a provider registration", () => {
    expect(
      providerRegistrationAttemptSchema.parse({
        status: "validation-failed",
        provider: null,
        validation: {
          valid: false,
          connectionState: "error",
          intakeState: null,
          validatedAt: "2026-07-15T12:00:00.000Z",
          availableVoices: [],
          error: {
            summary: "Speaker.bot is unreachable",
            cause: "No WebSocket server responded at 127.0.0.1:7680.",
            nextStep: "Start the Speaker.bot WebSocket server and retry.",
            severity: "error",
            occurredAt: "2026-07-15T12:00:00.000Z",
            referenceId: "provider-validation-1",
            correction: null
          }
        }
      }).status
    ).toBe("validation-failed");
  });

  it("blocks activation on blockers and requires confirmation for warnings", () => {
    const error = {
      summary: "No matching alerts",
      cause: null,
      nextStep: "Review the active alert set.",
      severity: "warning" as const,
      occurredAt: null,
      referenceId: null,
      correction: null
    };

    expect(
      evaluateProviderActivation({ matchedAlertCount: 0, unmatchedAlertCount: 2, blockers: [error], warnings: [] })
    ).toEqual({ allowed: false, requiresConfirmation: false });
    expect(
      evaluateProviderActivation({ matchedAlertCount: 1, unmatchedAlertCount: 1, blockers: [], warnings: [error] })
    ).toEqual({ allowed: true, requiresConfirmation: true });
  });
});
