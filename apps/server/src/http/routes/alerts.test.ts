import { DefaultAlertService, type AlertRule, type AlertService, type NormalizedStreamEvent } from "@stream-jams/core";
import { describe, expect, it, vi } from "vitest";
import { createAlertRouteTestApp as createServerApp } from "./test-support/route-test-app.js";
import { SqliteAlertRepository } from "../../modules/alerts/sqlite-alert-repository.js";
import { LocalManagementSessionService } from "../../modules/auth/management-session-service.js";
import { createInMemoryStreamJamsDatabase, type StreamJamsDatabase } from "../../modules/db/database.js";
import { createLocalManagementRateLimitPreHandler, LocalManagementRateLimiter } from "../middleware/local-management-rate-limit.js";
import { createTestManagementSecurity, managementTestHeaders } from "../test-support/management-security-fixture.js";
import type { AlertRuleRouteDependencies } from "./alerts.js";

describe("alert routes", () => {
  it("reports the active collection and individually disabled rules", async () => {
    using database = createInMemoryStreamJamsDatabase();
    const repository = new SqliteAlertRepository(database.connection);
    await repository.saveCollection({ id: "collection_main", name: "Main Alerts", enabled: true });
    await repository.saveCollection({ id: "collection_spare", name: "Spare", enabled: false });
    await repository.saveRule(createRule("rule_enabled", true));
    await repository.saveRule(createRule("rule_disabled", false));
    const { app, authHeaders } = await createAppWithAlerts(database);

    const response = await app.inject({ method: "GET", url: "/alerts/activation", headers: authHeaders });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      enabledCollectionIds: ["collection_main"],
      disabledRuleIds: ["rule_disabled"]
    });
  });

  it("publishes legacy sample tests once and omits client event identity", async () => {
    using database = createInMemoryStreamJamsDatabase();
    const submitManualSimulation = vi.fn(async () => ({ status: "accepted" as const, busId: "bus", eventId: "manual", consumers: [{ consumerId: "alerts", outcome: "admitted" as const, referenceId: null }] }));
    const { app, authHeaders } = await createAppWithAlerts(database, { submitManualSimulation });
    const response = await app.inject({ method: "POST", url: "/alerts/test", headers: authHeaders, payload: createSampleCheerEvent() });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "accepted", busId: "bus", eventId: "manual", consumers: [{ consumerId: "alerts", outcome: "admitted", referenceId: null }] });
    expect(submitManualSimulation).toHaveBeenCalledOnce();
    expect(submitManualSimulation).toHaveBeenCalledWith({ action: { kind: "simulate-canonical", event: expect.objectContaining({ type: "cheer", metadata: { sample: true } }) } });
    expect(submitManualSimulation.mock.calls[0]).not.toHaveProperty("0.action.event.id");
  });

  it("protects legacy simulation and rejects forged targets before publication", async () => {
    using database = createInMemoryStreamJamsDatabase();
    const submitManualSimulation = vi.fn(async () => ({ status: "accepted" as const, busId: "bus", eventId: "manual", consumers: [] }));
    const { app, authHeaders } = await createAppWithAlerts(database, { submitManualSimulation });
    const request = { method: "POST" as const, url: "/alerts/test", payload: createSampleCheerEvent() };
    expect((await app.inject(request)).statusCode).toBe(401);
    expect((await app.inject({ ...request, headers: { authorization: authHeaders.authorization! } })).statusCode).toBe(403);
    expect((await app.inject({ ...request, headers: { ...authHeaders, origin: "https://untrusted.example" } })).statusCode).toBe(403);
    for (const forged of [{ recipients: ["desktop"] }, { sourceRegistrationId: "forged" }]) {
      expect((await app.inject({ ...request, headers: authHeaders, payload: { ...request.payload, ...forged } })).statusCode).toBe(400);
    }
    expect(submitManualSimulation).not.toHaveBeenCalled();
  });

  it("rejects missing management sessions before reading alert activation", async () => {
    using database = createInMemoryStreamJamsDatabase();
    const { app } = await createAppWithAlerts(database);

    const response = await app.inject({
      method: "GET",
      url: "/alerts/activation"
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: "MANAGEMENT_SESSION_REQUIRED"
      }
    });
  });
});

async function createAppWithAlerts(
  database: StreamJamsDatabase,
  options: {
    readonly submitManualSimulation?: AlertRuleRouteDependencies["submitManualSimulation"];
  } = {}
) {
  const alertService = createAlertService(database);
  const managementSessionService = new LocalManagementSessionService({
    clock: () => new Date("2026-05-30T08:30:00.000Z"),
    generateId: () => "mgmt_alert-routes-session",
    sessionTtlMs: 60_000
  });
  const session = await managementSessionService.createSession();
  const managementRateLimiter = new LocalManagementRateLimiter({
    maxRequests: 100,
    windowMs: 60_000,
    clock: () => new Date("2026-05-30T08:30:00.000Z")
  });
  const app = createServerApp({
    metadata: {
      appName: "stream-jams",
      version: "1.2.3"
    },
    alertService,
    ...(options.submitManualSimulation === undefined
      ? {}
      : { submitManualSimulation: options.submitManualSimulation }),
    managementAuthPreHandler: createTestManagementSecurity(managementSessionService),
    managementRateLimitPreHandler: createLocalManagementRateLimitPreHandler({ limiter: managementRateLimiter })
  });

  return {
    app,
    authHeaders: managementTestHeaders(session, "POST")
  };
}

function createAlertService(database: StreamJamsDatabase): AlertService {
  return new DefaultAlertService({ repository: new SqliteAlertRepository(database.connection) });
}

function createRule(id: string, enabled: boolean): AlertRule {
  return {
    id,
    name: "Follow Alert",
    eventType: "follow",
    enabled,
    collectionIds: ["collection_main"],
    conditions: [],
    variants: [
      {
        id: `${id}_variant`,
        name: "Default",
        enabled: true,
        weight: 1,
        visualAssetId: null,
        audioAssetId: null,
        textTemplate: "Thanks {actor.displayName}!",
        ttsConfig: null,
        durationMs: 5000,
        layout: { x: 100, y: 200, width: 640, height: 360, zIndex: 1 }
      }
    ],
    cooldownSeconds: 30,
    priority: 10
  };
}

function createSampleCheerEvent(): NormalizedStreamEvent {
  return {
    id: "test_cheer_1",
    providerId: "twitch",
    sourcePlatform: "twitch",
    ingestProvider: "twitch",
    occurredAt: "2026-06-16T12:00:00.000Z",
    actor: {
      id: "sample-viewer",
      displayName: "Sample Viewer"
    },
    message: "Local test alert",
    metadata: {
      sample: true
    },
    type: "cheer",
    amount: 500
  };
}
