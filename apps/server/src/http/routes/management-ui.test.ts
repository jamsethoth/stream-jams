import { describe, expect, it, vi } from "vitest";
import {
  type AlertCreateInput,
  type AlertEditorDocument,
  type ProviderCapability,
  compatibilityAlertTextBoxStyle,
  compatibilityAlertTextStyle
} from "@stream-jams/core";
import { createManagementUiRouteTestApp as createServerApp } from "./test-support/route-test-app.js";
import { AlertAggregateConflictError } from "../../modules/alerts/alert-aggregate-mutation-store.js";
import { LocalManagementSessionService } from "../../modules/auth/management-session-service.js";
import {
  createLocalManagementRateLimitPreHandler,
  LocalManagementRateLimiter
} from "../middleware/local-management-rate-limit.js";
import { createTestManagementSecurity, managementTestHeaders } from "../test-support/management-security-fixture.js";
import {
  AlertEditorDeliveryBlockedError,
  AlertEditorLiveImpactConfirmationRequiredError
} from "../../modules/alerts/alert-editor-service.js";

describe("management UI contract routes", () => {
  it("returns every validated Slice 1 view through protected routes", async () => {
    const { app, authHeaders } = await createApp();

    const requests = [
      ["/management/home", "GET"],
      ["/management/providers?capability=event-source", "GET"],
      ["/management/providers/provider-twitch-main/activation-impact", "GET"],
      ["/management/providers/provider-speakerbot/tts-safety", "GET"],
      ["/management/alert-sets", "GET"],
      ["/management/alerts/alert-follow/editor", "GET"],
      ["/management/assets/library", "GET"],
      ["/management/diagnostics/workspace", "GET"],
      ["/management/settings/backup-summary", "GET"]
    ] as const;

    const responses = await Promise.all(
      requests.map(([url, method]) => app.inject({ method, url, headers: authHeaders }))
    );

    expect(responses.map((response) => response.statusCode)).toEqual(requests.map(() => 200));
    expect(responses[0]?.json()).toEqual({ readiness: [], activeAlertSet: null, alertConfiguration: { state: "no-active-set", enabledAlertCount: 0, items: [] }, actionableProblems: [] });
    expect(responses[1]?.json()).toEqual([expect.objectContaining({ id: "provider-twitch-main" })]);
    expect(responses[4]?.json()).toEqual([expect.objectContaining({ id: "set-default" })]);
    expect(responses[5]?.json()).toEqual(expect.objectContaining({ id: "alert-follow" }));
    expect(responses[8]?.json()).toEqual(expect.objectContaining({ state: "ready" }));
  });

  it("records a sanitized alert-editor client error through the protected management boundary", async () => {
    const { app, authHeaders, service } = await createApp();
    const response = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/editor/errors",
      headers: authHeaders,
      payload: {
        setId: "set-default",
        error: {
          summary: "The alert was not saved",
          cause: "Database write failed.",
          nextStep: "Review the selected profile and try again.",
          severity: "error",
          occurredAt: "2026-07-19T18:00:00.000Z",
          referenceId: "err_editor_save",
          correction: null
        }
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ referenceId: "err_editor_save" });
    expect(service.editorCommands).toContainEqual([
      "report-error",
      "alert-follow",
      "set-default",
      "err_editor_save"
    ]);
  });

  it("rejects missing auth and unsupported provider capabilities", async () => {
    const { app, authHeaders } = await createApp();

    const unauthorized = await app.inject({ method: "GET", url: "/management/home" });
    const invalidCapability = await app.inject({
      method: "GET",
      url: "/management/providers?capability=video",
      headers: authHeaders
    });

    expect(unauthorized.statusCode).toBe(401);
    expect(invalidCapability.statusCode).toBe(400);
    expect(invalidCapability.json()).toEqual({
      error: {
        code: "INVALID_PROVIDER_CAPABILITY",
        message: "Provider capability must be event-source, tts, or music-source"
      }
    });
  });

  it("lists the independent Music capability through the protected provider route", async () => {
    const { app, authHeaders } = await createApp();
    const response = await app.inject({ method: "GET", url: "/management/providers?capability=music-source", headers: authHeaders });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });

  it("runs protected local settings maintenance commands", async () => {
    const { app, authHeaders, service } = await createApp();

    const opened = await app.inject({ method: "POST", url: "/management/settings/open-data-folder", headers: authHeaders });
    const cleared = await app.inject({ method: "POST", url: "/management/settings/clear-old-logs", headers: authHeaders });

    expect(opened.statusCode).toBe(200);
    expect(opened.json()).toEqual({ dataDirectory: "C:/Users/James/.stream-jams/data" });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toEqual({ deletedCount: 3 });
    expect(service.maintenanceCommands).toEqual(["open-data-folder", "clear-old-logs"]);
  });

  it("returns a reference ID when retained-log cleanup fails", async () => {
    const { app, authHeaders, service } = await createApp();
    service.failLogCleanup = true;

    const response = await app.inject({ method: "POST", url: "/management/settings/clear-old-logs", headers: authHeaders });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        id: "err_settings_maintenance",
        message: "A server error occurred. Use the error ID to find details in backend logs."
      }
    });
  });

  it("updates asset metadata, reports candidate replacement impact, and deletes unused assets", async () => {
    const { app, authHeaders, service } = await createApp();

    const updated = await app.inject({
      method: "PATCH",
      url: "/management/assets/asset-image",
      headers: authHeaders,
      payload: { displayName: "Winter follower", tags: ["Winter", "follow"] }
    });
    const impact = await app.inject({
      method: "GET",
      url: "/management/assets/asset-image/change-impact?candidateMediaType=audio",
      headers: authHeaders
    });
    const deleted = await app.inject({
      method: "DELETE",
      url: "/management/assets/asset-image",
      headers: authHeaders
    });

    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ displayName: "Winter follower", tags: ["winter", "follow"] });
    expect(impact.statusCode).toBe(200);
    expect(impact.json()).toMatchObject({ assetId: "asset-image" });
    expect(deleted.statusCode).toBe(204);
    expect(service.assetCommands).toEqual([
      ["metadata", "asset-image", { displayName: "Winter follower", tags: ["winter", "follow"] }],
      ["impact", "asset-image", "audio"],
      ["delete", "asset-image"]
    ]);
  });

  it("loads, saves, and sends an alert editor document through distinct commands", async () => {
    const { app, authHeaders, service } = await createApp();
    const loaded = await app.inject({
      method: "GET",
      url: "/management/alerts/alert-follow/editor",
      headers: authHeaders
    });
    const document = loaded.json();
    expect(document.layers[0]).toMatchObject({
      textStyle: compatibilityAlertTextStyle,
      boxStyle: compatibilityAlertTextBoxStyle
    });
    const saved = await app.inject({
      method: "PUT",
      url: "/management/alerts/alert-follow/editor",
      headers: authHeaders,
      payload: {
        document: { ...document, name: "Follower welcome" },
        confirmLiveImpact: true,
        priorityAssignments: [{ variationId: "variant-vip", priority: 2 }]
      }
    });
    const sent = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/editor/test",
      headers: authHeaders,
      payload: {
        document,
        targetProfileId: "landscape",
        samplePayload: { userName: "James" },
        includeAudio: false,
        includeTts: false
      }
    });
    const deviceOnly = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/editor/test",
      headers: authHeaders,
      payload: {
        document,
        targetProfileId: null,
        samplePayload: { userName: "James" },
        includeAudio: true,
        includeTts: true
      }
    });

    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ name: "Follower welcome" });
    expect(sent.statusCode).toBe(200);
    expect(sent.json()).toEqual({
      status: "queued", targetProfileId: "landscape", referenceId: "ref-editor-test", test: true,
      deliveredDestinations: [], unavailableDestinations: []
    });
    expect(deviceOnly.statusCode, deviceOnly.body).toBe(200);
    expect(deviceOnly.json()).toMatchObject({ targetProfileId: null, deliveredDestinations: [], unavailableDestinations: [] });
    expect(service.editorCommands).toEqual([
      ["save", "alert-follow", "Follower welcome", true, [{ variationId: "variant-vip", priority: 2 }]],
      ["test", "alert-follow", "landscape"],
      ["test", "alert-follow", null]
    ]);
  });

  it("records an actionable device-only correction when no destination can receive the test", async () => {
    const { app, authHeaders, service } = await createApp();
    const document = (await app.inject({
      method: "GET", url: "/management/alerts/alert-follow/editor", headers: authHeaders
    })).json();
    service.nextEditorTestError = new AlertEditorDeliveryBlockedError(
      "No included test content can reach an available destination."
    );

    const response = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/editor/test",
      headers: authHeaders,
      payload: { document, targetProfileId: null, samplePayload: {}, includeAudio: true, includeTts: true }
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        code: "ALERT_EDITOR_TEST_BLOCKED",
        id: "err_settings_maintenance",
        message: "No included test content can reach an available destination."
      }
    });
    expect(service.reportedEditorErrors.at(-1)?.nextStep).toBe(
      "Connect and review a Browser Source or choose an available device route, then try again."
    );
  });

  it("protects and validates sibling variation context for default and variation editor IDs", async () => {
    const { app, authHeaders, service } = await createApp();

    const unauthorized = await app.inject({
      method: "GET",
      url: "/management/alerts/alert-follow/editor/variation-context"
    });
    const defaultResponse = await app.inject({
      method: "GET",
      url: "/management/alerts/alert-follow/editor/variation-context",
      headers: authHeaders
    });
    const variationResponse = await app.inject({
      method: "GET",
      url: "/management/alerts/variant-vip/editor/variation-context",
      headers: authHeaders
    });

    expect(unauthorized.statusCode).toBe(401);
    expect(defaultResponse.statusCode).toBe(200);
    expect(defaultResponse.json()).toEqual(variationResponse.json());
    expect(defaultResponse.json()).toEqual({
      ruleId: "alert-follow",
      eventType: "follow",
      candidates: [
        {
          editorId: "alert-follow",
          variantId: "variant-follow",
          kind: "default",
          name: "New follower",
          enabled: true,
          conditions: [],
          weight: 1,
          priority: null
        },
        {
          editorId: "variant-vip",
          variantId: "variant-vip",
          kind: "variation",
          name: "VIP follower",
          enabled: false,
          conditions: [{ field: "actor.displayName", operator: "equals", value: "James" }],
          weight: 3,
          priority: 7
        }
      ]
    });
    expect(service.editorCommands).toEqual([
      ["variation-context", "alert-follow"],
      ["variation-context", "variant-vip"]
    ]);
  });

  it("fails closed when the variation context service returns a malformed projection", async () => {
    const { app, authHeaders, service } = await createApp();
    vi.spyOn(service, "getAlertVariationAuthoringContext").mockResolvedValue({
      ruleId: "alert-follow",
      eventType: "follow",
      candidates: []
    } as never);

    const response = await app.inject({
      method: "GET",
      url: "/management/alerts/alert-follow/editor/variation-context",
      headers: authHeaders
    });

    expect(response.statusCode).toBe(500);
  });

  it("rejects an unknown alert font before calling the save command", async () => {
    const { app, authHeaders, service } = await createApp();
    const document = (await app.inject({
      method: "GET",
      url: "/management/alerts/alert-follow/editor",
      headers: authHeaders
    })).json();

    const response = await app.inject({
      method: "PUT",
      url: "/management/alerts/alert-follow/editor",
      headers: authHeaders,
      payload: {
        confirmLiveImpact: true,
        document: {
          ...document,
          layers: [{
            id: "layer-text",
            name: "Message",
            type: "text",
            visible: true,
            order: 0,
            template: "Welcome, {userName}!",
            textStyle: {
              fontPreset: "https://fonts.invalid/custom.woff2",
              fontSizePx: 32,
              fontWeight: 800,
              lineHeight: 1.15,
              horizontalAlign: "center",
              verticalAlign: "center",
              color: "#FFFFFFFF",
              shadow: null
            },
            boxStyle: {
              backgroundColor: "#00000000",
              paddingPx: 0,
              cornerRadiusPx: 0,
              shadow: null
            },
            animation: {
              mode: "preset",
              entrance: "fade",
              exit: "fade",
              durationMs: 300,
              delayMs: 0,
              easing: "ease-out"
            }
          }]
        }
      }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        code: "INVALID_ALERT_EDITOR_DOCUMENT"
      }
    });
    expect(service.editorCommands).not.toContainEqual(expect.arrayContaining(["save"]));
  });

  it("requires explicit confirmation when an editor save can change live output", async () => {
    const { app, authHeaders } = await createApp();
    const document = (await app.inject({
      method: "GET",
      url: "/management/alerts/alert-follow/editor",
      headers: authHeaders
    })).json();

    const response = await app.inject({
      method: "PUT",
      url: "/management/alerts/alert-follow/editor",
      headers: authHeaders,
      payload: { document: { ...document, name: "Unconfirmed change" } }
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: {
        code: "ALERT_EDITOR_LIVE_IMPACT_CONFIRMATION_REQUIRED",
        message: expect.stringContaining("confirm")
      }
    });
  });

  it("validates and registers providers without combining the two operations", async () => {
    const { app, authHeaders, service } = await createApp();
    const setup = {
      name: "Primary Streamer.bot",
      kind: "streamerbot",
      configuration: { protocol: "ws", host: "127.0.0.1", port: 8080, endpoint: "/" },
      credential: "secret"
    };

    const validation = await app.inject({
      method: "POST",
      url: "/management/providers/validate",
      headers: authHeaders,
      payload: setup
    });
    expect(validation.statusCode).toBe(200);
    expect(validation.json()).toEqual(expect.objectContaining({ valid: true }));
    expect(service.registeredSetups).toEqual([]);

    const registration = await app.inject({
      method: "POST",
      url: "/management/providers",
      headers: authHeaders,
      payload: setup
    });
    expect(registration.statusCode).toBe(201);
    expect(registration.json()).toEqual(expect.objectContaining({ status: "registered" }));
    expect(service.registeredSetups).toEqual([{
      ...setup,
      configuration: {
        ...setup.configuration,
        allowUnauthenticatedLocalConnection: false,
        externalSubscriptions: [],
        twitchBroadcasterId: null,
        forwardTwitchEvents: true
      }
    }]);
  });

  it("rejects unsafe provider settings with safe client errors before validation or registration", async () => {
    const { app, authHeaders, service } = await createApp();
    for (const url of ["/management/providers/validate", "/management/providers"]) {
      const response = await app.inject({ method: "POST", url, headers: authHeaders, payload: {
        name: "Local Streamer.bot", kind: "streamerbot", configuration: { protocol: "ws", host: "user:credential-sentinel@example.com", port: 8080, endpoint: "/" }, credential: "password-sentinel"
      } });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: "INVALID_PROVIDER_CONFIGURATION", message: expect.stringContaining("loopback") } });
      expect(response.body).not.toContain("credential-sentinel");
      expect(response.body).not.toContain("password-sentinel");
    }
    expect(service.registeredSetups).toEqual([]);
  });

  it("deactivates a registered provider through an explicit command", async () => {
    const { app, authHeaders, service } = await createApp();

    const response = await app.inject({
      method: "POST",
      url: "/management/providers/provider-twitch-main/deactivate",
      headers: authHeaders
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: "provider-twitch-main", active: false, intakeState: "inactive" });
    expect(service.deactivationRequests).toEqual(["provider-twitch-main"]);
  });

  it("returns provider details and applies activation, safety, and voice-test commands", async () => {
    const { app, authHeaders, service } = await createApp();
    const detail = await app.inject({
      method: "GET",
      url: "/management/providers/provider-speakerbot",
      headers: authHeaders
    });
    const activation = await app.inject({
      method: "POST",
      url: "/management/providers/provider-twitch-main/activate",
      headers: authHeaders,
      payload: { confirmWarnings: true }
    });
    const safety = await app.inject({
      method: "PUT",
      url: "/management/providers/provider-speakerbot/tts-safety",
      headers: authHeaders,
      payload: { defaultVoiceId: "voice-2", volume: 0.7, minimumRate: 0.75, maximumRate: 1.5, maximumTextLength: 180 }
    });
    const voice = await app.inject({
      method: "POST",
      url: "/management/providers/provider-speakerbot/test-voice",
      headers: authHeaders
    });

    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toEqual(expect.objectContaining({ provider: expect.objectContaining({ id: "provider-speakerbot" }) }));
    expect(activation.statusCode).toBe(200);
    expect(service.activationRequests).toEqual([{ providerId: "provider-twitch-main", confirmWarnings: true }]);
    expect(safety.statusCode).toBe(200);
    expect(voice.statusCode).toBe(200);
    expect(voice.json()).toEqual({ delivered: true, error: null });
  });

  it("answers an alert set command that lost a race with a 409 the operator can retry", async () => {
    const { app, authHeaders, service } = await createApp();
    vi.spyOn(service, "renameAlertSet").mockRejectedValueOnce(new AlertAggregateConflictError("alert collection", "set-default"));

    const response = await app.inject({
      method: "PATCH",
      url: "/management/alert-sets/set-default",
      headers: authHeaders,
      payload: { name: "Everyday" }
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: {
        code: "ALERT_CONFIGURATION_CHANGED",
        message: "This alert set changed while your change was being saved. Refresh it and try again."
      }
    });
  });

  it("records an editor save that lost a race as a 409 with a reference ID", async () => {
    const { app, authHeaders, service } = await createApp();
    const document = (await app.inject({
      method: "GET", url: "/management/alerts/alert-follow/editor", headers: authHeaders
    })).json();
    vi.spyOn(service, "saveAlertEditorDocument").mockRejectedValueOnce(new AlertAggregateConflictError("alert rule", "alert-follow"));

    const response = await app.inject({
      method: "PUT",
      url: "/management/alerts/alert-follow/editor",
      headers: authHeaders,
      payload: { document, confirmLiveImpact: true }
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        code: "ALERT_CONFIGURATION_CHANGED",
        id: "err_settings_maintenance",
        message: "This alert changed while your edit was being saved. Reload the editor to see the latest version, then reapply your edit."
      }
    });
    expect(service.reportedEditorErrors.at(-1)).toMatchObject({
      summary: "The alert was not saved",
      cause: expect.stringContaining("changed while your edit was being saved"),
      nextStep: "Reload the editor to see the latest version, then reapply your edit.",
      referenceId: "err_settings_maintenance"
    });
  });

  it("manages alert sets without routing commands through the legacy collection API", async () => {
    const { app, authHeaders, service } = await createApp();

    const detail = await app.inject({ method: "GET", url: "/management/alert-sets/set-default", headers: authHeaders });
    const created = await app.inject({
      method: "POST",
      url: "/management/alert-sets",
      headers: authHeaders,
      payload: { name: "Spooky season" }
    });
    const renamed = await app.inject({
      method: "PATCH",
      url: "/management/alert-sets/set-default",
      headers: authHeaders,
      payload: { name: "Everyday" }
    });
    const duplicated = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/duplicate",
      headers: authHeaders,
      payload: { name: "Everyday copy" }
    });
    const impact = await app.inject({
      method: "GET",
      url: "/management/alert-sets/set-default/activation-impact",
      headers: authHeaders
    });
    const activated = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/activate",
      headers: authHeaders,
      payload: { confirmWarnings: true }
    });
    const reviewed = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/starter-review",
      headers: authHeaders
    });
    const alertCreated = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/alerts",
      headers: authHeaders,
      payload: { eventType: "cheer", name: "Big cheer" }
    });
    const enabled = await app.inject({
      method: "PATCH",
      url: "/management/alerts/alert-follow/enabled",
      headers: authHeaders,
      payload: { enabled: true }
    });
    const variation = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/variations",
      headers: authHeaders,
      payload: { name: "VIP follower" }
    });
    const alertCopy = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/duplicate",
      headers: authHeaders
    });
    const resetAlert = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/reset",
      headers: authHeaders,
      payload: { confirmLiveImpact: true }
    });
    const deletedAlert = await app.inject({
      method: "DELETE",
      url: "/management/alerts/variant-vip",
      headers: authHeaders,
      payload: { confirmLiveImpact: true }
    });
    const deleted = await app.inject({ method: "DELETE", url: "/management/alert-sets/set-seasonal", headers: authHeaders });

    expect([detail, created, renamed, duplicated, impact, activated, reviewed, alertCreated, enabled, variation, alertCopy, resetAlert].map((response) => response.statusCode)).toEqual([
      200,
      201,
      200,
      201,
      200,
      200,
      200,
      201,
      200,
      201,
      201,
      200
    ]);
    expect(deletedAlert.statusCode).toBe(204);
    expect(deleted.statusCode).toBe(204);
    expect(service.alertSetCommands).toEqual([
      ["create", "Spooky season"],
      ["rename", "set-default", "Everyday"],
      ["duplicate", "set-default", "Everyday copy"],
      ["activate", "set-default", true],
      ["review", "set-default"],
      ["create-alert", "set-default", "cheer", "Big cheer"],
      ["enable-alert", "alert-follow", true],
      ["create-variation", "alert-follow", "VIP follower"],
      ["duplicate-alert", "alert-follow"],
      ["reset-alert", "alert-follow", true],
      ["delete-alert", "variant-vip", true],
      ["delete", "set-seasonal"]
    ]);
  });

  it("strips a legacy starter theme at the parsed alert-create boundary", async () => {
    const { app, authHeaders, service } = await createApp();

    const response = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/alerts",
      headers: authHeaders,
      payload: { eventType: "cheer", name: "Bold cheer", themeId: "bold-pop" }
    });

    expect(response.statusCode).toBe(201);
    expect(service.alertCreateInputs).toEqual([{ eventType: "cheer", name: "Bold cheer" }]);
    expect(service.alertSetCommands).toEqual([
      ["create-alert", "set-default", "cheer", "Bold cheer"]
    ]);
  });

  it("passes selected reward intent through the parsed alert-create boundary", async () => {
    const { app, authHeaders, service } = await createApp();

    const response = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/alerts",
      headers: authHeaders,
      payload: {
        eventType: "channel_point_redemption",
        name: "Shared rewards",
        channelPointRewardSelection: {
          mode: "selected",
          rewardIds: ["reward-second", "reward-first"]
        }
      }
    });

    expect(response.statusCode).toBe(201);
    expect(service.alertCreateInputs).toEqual([{
      eventType: "channel_point_redemption",
      name: "Shared rewards",
      channelPointRewardSelection: {
        mode: "selected",
        rewardIds: ["reward-second", "reward-first"]
      }
    }]);
  });

  it.each([
    ["empty", { eventType: "channel_point_redemption", name: "Empty", channelPointRewardSelection: { mode: "selected", rewardIds: [] } }],
    ["duplicate", { eventType: "channel_point_redemption", name: "Duplicate", channelPointRewardSelection: { mode: "selected", rewardIds: ["private-reward", "private-reward"] } }],
    ["oversized", { eventType: "channel_point_redemption", name: "Oversized", channelPointRewardSelection: { mode: "selected", rewardIds: Array.from({ length: 51 }, (_, index) => `private-${index}`) } }],
    ["non-redemption", { eventType: "cheer", name: "Cheer", channelPointRewardSelection: { mode: "all" } }]
  ])("rejects %s reward selection without invoking alert creation", async (_label, payload) => {
    const { app, authHeaders, service } = await createApp();

    const response = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/alerts",
      headers: authHeaders,
      payload
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: {
        code: "INVALID_ALERT_CREATE_INPUT",
        message: "Choose a supported event type and reward selection, and enter an alert name between 1 and 120 characters."
      }
    });
    expect(service.alertCreateInputs).toEqual([]);
    expect(service.alertSetCommands).toEqual([]);
  });

  it.each(["goal_begin", "goal_progress", "goal_end"])("rejects the Creator Goal event %s at the alert-create boundary", async eventType => {
    const { app, authHeaders, service } = await createApp();

    const response = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/alerts",
      headers: authHeaders,
      payload: { eventType, name: "Unsupported goal alert" }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_ALERT_CREATE_INPUT" } });
    expect(service.alertCreateInputs).toEqual([]);
    expect(service.alertSetCommands).toEqual([]);
  });

  it("ignores an unknown legacy starter theme", async () => {
    const { app, authHeaders, service } = await createApp();

    const response = await app.inject({
      method: "POST",
      url: "/management/alert-sets/set-default/alerts",
      headers: authHeaders,
      payload: { eventType: "cheer", name: "Unknown theme", themeId: "laser-grid" }
    });

    expect(response.statusCode).toBe(201);
    expect(service.alertCreateInputs).toEqual([{ eventType: "cheer", name: "Unknown theme" }]);
    expect(service.alertSetCommands).toEqual([
      ["create-alert", "set-default", "cheer", "Unknown theme"]
    ]);
  });

  it("rejects malformed alert-set command input with actionable client errors", async () => {
    const { app, authHeaders } = await createApp();
    const invalidName = await app.inject({
      method: "POST",
      url: "/management/alert-sets",
      headers: authHeaders,
      payload: { name: " " }
    });
    const invalidEnabled = await app.inject({
      method: "PATCH",
      url: "/management/alerts/alert-follow/enabled",
      headers: authHeaders,
      payload: { enabled: "yes" }
    });
    const invalidVariation = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/variations",
      headers: authHeaders,
      payload: { name: "" }
    });
    const invalidReset = await app.inject({
      method: "POST",
      url: "/management/alerts/alert-follow/reset",
      headers: authHeaders,
      payload: { confirmLiveImpact: "yes" }
    });

    expect(invalidName.statusCode).toBe(400);
    expect(invalidVariation.statusCode).toBe(400);
    expect(invalidReset.statusCode).toBe(400);
    expect(invalidName.json()).toEqual({
      error: {
        code: "INVALID_ALERT_SET_NAME",
        message: "Enter an alert set name between 1 and 120 characters."
      }
    });
    expect(invalidEnabled.statusCode).toBe(400);
    expect(invalidEnabled.json()).toEqual({
      error: {
        code: "INVALID_ALERT_ENABLED_STATE",
        message: "enabled must be true or false"
      }
    });
  });
});

async function createApp() {
  const managementSessionService = new LocalManagementSessionService({
    clock: () => new Date("2026-07-15T05:00:00.000Z"),
    generateId: () => "mgmt_ui-contract-session",
    sessionTtlMs: 60_000
  });
  const session = await managementSessionService.createSession();
  const managementRateLimiter = new LocalManagementRateLimiter({
    maxRequests: 100,
    windowMs: 60_000,
    clock: () => new Date("2026-07-15T05:00:00.000Z")
  });
  const service = new StubManagementUiQueryService();
  const dependencies = {
    metadata: { appName: "stream-jams", version: "0.0.0" },
    managementOverviewService: {
      getHomeSetupSummary: () => service.getHomeSetupSummary(),
      listRegisteredProviders: (capability: ProviderCapability) => service.listRegisteredProviders(capability),
      getRegisteredProvider: (providerId: string) => service.getRegisteredProvider(providerId)
    },
    providerManagementService: {
      validateProvider: () => service.validateProviderSetup(),
      registerProvider: (input: unknown) => service.registerProvider(input),
      activateProvider: (providerId: string, confirmWarnings: boolean) => service.activateProvider(providerId, confirmWarnings),
      deactivateProvider: (providerId: string) => service.deactivateProvider(providerId),
      getActivationImpact: () => service.getProviderActivationImpact(),
      getTtsSafety: () => service.getTtsProviderSafetySettings(),
      updateTtsSafety: (providerId: string, settings: unknown) => service.updateTtsProviderSafetySettings(providerId, settings),
      testVoice: () => service.testProviderVoice()
    },
    alertSetManagementService: {
      listSets: () => service.listAlertSets(),
      getSet: () => service.getAlertSet(),
      createSet: (input: { readonly name: string }) => service.createAlertSet(input),
      createAlert: (setId: string, input: AlertCreateInput) => service.createAlert(setId, input),
      renameSet: (setId: string, input: { readonly name: string }) => service.renameAlertSet(setId, input),
      duplicateSet: (setId: string, input: { readonly name: string }) => service.duplicateAlertSet(setId, input),
      getActivationImpact: () => service.getAlertSetActivationImpact(),
      activateSet: (setId: string, confirmWarnings: boolean) => service.activateAlertSet(setId, confirmWarnings),
      markStarterReviewComplete: (setId: string) => service.markStarterAlertSetReviewComplete(setId),
      setAlertEnabled: (alertId: string, enabled: boolean) => service.setManagedAlertEnabled(alertId, enabled),
      createAlertVariation: (alertId: string, input: { readonly name: string }) => service.createAlertVariation(alertId, input),
      duplicateManagedAlert: (alertId: string) => service.duplicateManagedAlert(alertId),
      resetManagedAlert: (alertId: string, confirmLiveImpact: boolean) => service.resetManagedAlert(alertId, confirmLiveImpact),
      deleteManagedAlert: (alertId: string, confirmLiveImpact: boolean) => service.deleteManagedAlert(alertId, confirmLiveImpact),
      deleteSet: (setId: string) => service.deleteAlertSet(setId)
    },
    alertEditorService: {
      getDocument: () => service.getAlertEditorDocument(),
      getVariationContext: (alertId: string) => service.getAlertVariationAuthoringContext(alertId),
      saveDocument: (alertId: string, document: AlertEditorDocument, confirmLiveImpact: boolean, priorityAssignments: readonly { readonly variationId: string; readonly priority: number }[]) =>
        service.saveAlertEditorDocument(alertId, document, confirmLiveImpact, priorityAssignments),
      sendTest: (alertId: string, request: { readonly targetProfileId: "landscape" | "vertical" | null }) =>
        service.sendAlertEditorTest(alertId, request)
    },
    managementAssetLibraryService: {
      listItems: () => service.listAssetLibraryItems(),
      updateMetadata: (assetId: string, input: { readonly displayName: string; readonly tags: readonly string[] }) =>
        service.updateAssetMetadata(assetId, input),
      getChangeImpact: (assetId: string, candidateMediaType?: "image" | "gif" | "video" | "audio") =>
        service.getAssetChangeImpact(assetId, candidateMediaType),
      deleteAsset: (assetId: string) => service.deleteAsset(assetId),
      repairDuration: async () => { throw new Error("not configured"); }
    },
    reportAlertEditorError: (alertId: string, input: Parameters<StubManagementUiQueryService["reportAlertEditorError"]>[1]) =>
      service.reportAlertEditorError(alertId, input),
    getDiagnosticsWorkspace: () => service.getDiagnosticsWorkspace(),
    getConfigurationBackupSummary: () => service.getConfigurationBackupSummary(),
    openDataFolder: () => service.openDataFolder(),
    clearOldLogs: () => service.clearOldLogs(),
    managementAuthPreHandler: createTestManagementSecurity(managementSessionService),
    managementRateLimitPreHandler: createLocalManagementRateLimitPreHandler({ limiter: managementRateLimiter }),
    generateServerErrorId: () => "err_settings_maintenance",
    serverErrorLogger: vi.fn()
  } as unknown as Parameters<typeof createServerApp>[0];

  return {
    app: createServerApp(dependencies),
    authHeaders: managementTestHeaders(session, "POST"),
    service
  };
}

class StubManagementUiQueryService {
  readonly registeredSetups: unknown[] = [];
  readonly activationRequests: Array<{ readonly providerId: string; readonly confirmWarnings: boolean }> = [];
  readonly deactivationRequests: string[] = [];
  readonly alertSetCommands: unknown[][] = [];
  readonly alertCreateInputs: AlertCreateInput[] = [];
  readonly assetCommands: unknown[][] = [];
  readonly editorCommands: unknown[][] = [];
  readonly reportedEditorErrors: Array<{ readonly nextStep: string }> = [];
  nextEditorTestError: Error | null = null;
  readonly maintenanceCommands: string[] = [];
  failLogCleanup = false;

  async getHomeSetupSummary() {
    return { readiness: [], activeAlertSet: null, alertConfiguration: { state: "no-active-set" as const, enabledAlertCount: 0, items: [] }, actionableProblems: [] };
  }

  async listRegisteredProviders(capability: ProviderCapability) {
    return capability === "event-source"
      ? [
          {
            id: "provider-twitch-main",
            name: "Main Twitch",
            kind: "twitch" as const,
            capability,
            active: true,
            connectionState: "connected" as const,
            intakeState: "active" as const,
            validatedAt: "2026-07-15T05:00:00.000Z",
            error: null,
            usedByAlertCount: 4
          }
        ]
      : [];
  }

  async getProviderActivationImpact() {
    return { matchedAlertCount: 4, unmatchedAlertCount: 0, blockers: [], warnings: [] };
  }

  async getRegisteredProvider(providerId: string) {
    return {
      provider: {
        id: providerId,
        name: "Speaker.bot",
        kind: "speakerbot" as const,
        capability: "tts" as const,
        active: true,
        connectionState: "connected" as const,
        intakeState: null,
        validatedAt: "2026-07-15T05:00:00.000Z",
        error: null,
        usedByAlertCount: 2
      },
      configuration: { protocol: "ws", host: "127.0.0.1", port: 7680, endpoint: "/" },
      availableVoices: [{ id: "voice-1", label: "Default" }],
      ttsSafety: { defaultVoiceId: "voice-1", volume: 0.8, minimumRate: 0.5, maximumRate: 2, maximumTextLength: 240 }
    };
  }

  async validateProviderSetup() {
    return {
      valid: true,
      connectionState: "connected" as const,
      intakeState: "inactive" as const,
      validatedAt: "2026-07-15T05:00:00.000Z",
      availableVoices: [],
      error: null
    };
  }

  async registerProvider(input: unknown) {
    this.registeredSetups.push(input);
    return {
      status: "registered" as const,
      provider: await this.getRegisteredProvider("provider-streamerbot"),
      validation: await this.validateProviderSetup()
    };
  }

  async activateProvider(providerId: string, confirmWarnings: boolean) {
    this.activationRequests.push({ providerId, confirmWarnings });
    return {
      provider: (await this.getRegisteredProvider(providerId)).provider,
      replacedProviderId: null,
      impact: await this.getProviderActivationImpact()
    };
  }

  async deactivateProvider(providerId: string) {
    this.deactivationRequests.push(providerId);
    return {
      ...(await this.getRegisteredProvider(providerId)).provider,
      capability: "event-source" as const,
      kind: "twitch" as const,
      active: false,
      intakeState: "inactive" as const
    };
  }

  async updateTtsProviderSafetySettings(_providerId: string, settings: unknown) {
    return settings;
  }

  async testProviderVoice() {
    return { delivered: true, error: null };
  }

  async getTtsProviderSafetySettings() {
    return { defaultVoiceId: "voice-1", volume: 0.8, minimumRate: 0.5, maximumRate: 2, maximumTextLength: 240 };
  }

  async listAlertSets() {
    return [alertSetOverview()];
  }

  async getAlertSet() {
    return { overview: alertSetOverview(), inventory: [alertInventoryRow()], browserSources: [] };
  }

  async createAlertSet(input: { readonly name: string }) {
    this.alertSetCommands.push(["create", input.name]);
    return { ...alertSetOverview(), id: "set-seasonal", name: input.name, active: false, starter: false };
  }

  async createAlert(setId: string, input: AlertCreateInput) {
    this.alertCreateInputs.push(structuredClone(input));
    this.alertSetCommands.push(["create-alert", setId, input.eventType, input.name]);
    return {
      ...alertInventoryRow(),
      id: "alert-cheer",
      setId,
      eventType: input.eventType,
      name: input.name,
      previewText: "Thanks for the cheer, {actor.displayName}!"
    };
  }

  async renameAlertSet(setId: string, input: { readonly name: string }) {
    this.alertSetCommands.push(["rename", setId, input.name]);
    return { ...alertSetOverview(), id: setId, name: input.name };
  }

  async duplicateAlertSet(setId: string, input: { readonly name: string }) {
    this.alertSetCommands.push(["duplicate", setId, input.name]);
    return { ...alertSetOverview(), id: "set-copy", name: input.name, active: false, starter: false };
  }

  async getAlertSetActivationImpact() {
    return alertSetActivationImpact();
  }

  async activateAlertSet(setId: string, confirmWarnings: boolean) {
    this.alertSetCommands.push(["activate", setId, confirmWarnings]);
    return { activeSet: alertSetOverview(), replacedSetId: null, impact: alertSetActivationImpact() };
  }

  async markStarterAlertSetReviewComplete(setId: string) {
    this.alertSetCommands.push(["review", setId]);
    return { ...alertSetOverview(), starterReviewState: "complete" as const };
  }

  async setManagedAlertEnabled(alertId: string, enabled: boolean) {
    this.alertSetCommands.push(["enable-alert", alertId, enabled]);
    return { overview: alertSetOverview(), inventory: [{ ...alertInventoryRow(), enabled }], browserSources: [] };
  }

  async createAlertVariation(alertId: string, input: { readonly name: string }) {
    this.alertSetCommands.push(["create-variation", alertId, input.name]);
    return {
      ...alertInventoryRow(),
      id: "variant-vip",
      parentAlertId: alertId,
      kind: "variation" as const,
      name: input.name
    };
  }

  async duplicateManagedAlert(alertId: string) {
    this.alertSetCommands.push(["duplicate-alert", alertId]);
    return { ...alertInventoryRow(), id: "alert-follow-copy", name: "New follower copy" };
  }

  async resetManagedAlert(alertId: string, confirmLiveImpact: boolean) {
    this.alertSetCommands.push(["reset-alert", alertId, confirmLiveImpact]);
    return alertInventoryRow();
  }

  async deleteManagedAlert(alertId: string, confirmLiveImpact: boolean) {
    this.alertSetCommands.push(["delete-alert", alertId, confirmLiveImpact]);
  }

  async deleteAlertSet(setId: string) {
    this.alertSetCommands.push(["delete", setId]);
  }

  async getAlertEditorDocument() {
    return { schemaVersion: 1,
      id: "alert-follow",
      setId: "set-default",
      providerKind: "twitch" as const,
      eventType: "follow" as const,
      kind: "default" as const,
      parentAlertId: null,
      name: "New follower",
      enabled: true,
      conditions: [],
      variantConditions: [],
      weight: 1,
      priority: null,
      cooldownSeconds: 0,
      rulePriority: 0,
      durationMs: 5000,
      layers: [{
        id: "layer-text",
        name: "Message",
        type: "text" as const,
        visible: true,
        order: 0,
        template: "Thanks, {userName}!",
        animation: {
          mode: "preset" as const,
          entrance: "fade",
          exit: "fade",
          durationMs: 300,
          delayMs: 0,
          easing: "ease-out"
        }
      }],
      targetProfiles: [
        { id: "landscape" as const, enabled: true, reviewState: "ready" as const, layerLayouts: [] },
        { id: "vertical" as const, enabled: false, reviewState: "needs-review" as const, layerLayouts: [] }
      ],
      samplePayloads: [
        { id: "sample-normal", label: "Normal follower", kind: "built-in" as const, payload: { userName: "viewer" } }
      ]
    };
  }

  async getAlertVariationAuthoringContext(alertId: string) {
    this.editorCommands.push(["variation-context", alertId]);
    return {
      ruleId: "alert-follow",
      eventType: "follow" as const,
      candidates: [
        {
          editorId: "alert-follow",
          variantId: "variant-follow",
          kind: "default" as const,
          name: "New follower",
          enabled: true,
          conditions: [],
          weight: 1,
          priority: null
        },
        {
          editorId: "variant-vip",
          variantId: "variant-vip",
          kind: "variation" as const,
          name: "VIP follower",
          enabled: false,
          conditions: [{ field: "actor.displayName", operator: "equals" as const, value: "James" }],
          weight: 3,
          priority: 7
        }
      ]
    };
  }

  async saveAlertEditorDocument(
    alertId: string,
    document: AlertEditorDocument,
    confirmLiveImpact: boolean,
    priorityAssignments: readonly { readonly variationId: string; readonly priority: number }[]
  ) {
    if (!confirmLiveImpact) throw new AlertEditorLiveImpactConfirmationRequiredError(["landscape"]);
    this.editorCommands.push(["save", alertId, document.name, confirmLiveImpact, priorityAssignments]);
    return document;
  }

  async sendAlertEditorTest(alertId: string, request: { readonly targetProfileId: "landscape" | "vertical" | null }) {
    if (this.nextEditorTestError !== null) throw this.nextEditorTestError;
    this.editorCommands.push(["test", alertId, request.targetProfileId]);
    return { status: "queued" as const, targetProfileId: request.targetProfileId, referenceId: "ref-editor-test", test: true as const };
  }

  async reportAlertEditorError(alertId: string, input: {
    readonly setId: string | null;
    readonly error: { readonly referenceId: string | null; readonly nextStep: string };
  }) {
    this.editorCommands.push(["report-error", alertId, input.setId, input.error.referenceId]);
    this.reportedEditorErrors.push(input.error);
    return { referenceId: input.error.referenceId ?? "ui_editor_fallback" };
  }

  async listAssetLibraryItems() {
    return [];
  }

  async updateAssetMetadata(assetId: string, input: { readonly displayName: string; readonly tags: readonly string[] }) {
    this.assetCommands.push(["metadata", assetId, input]);
    return {
      id: assetId,
      originalFileName: "asset.png",
      mediaType: "image" as const,
      mimeType: "image/png",
      sizeBytes: 1,
      width: null,
      height: null,
      durationMs: null,
      health: "available" as const,
      createdAt: "2026-07-15T05:00:00.000Z",
      updatedAt: "2026-07-15T05:00:00.000Z",
      usage: { assetId, totalUsageCount: 0, usages: [] },
      ...input
    };
  }

  async getAssetChangeImpact(assetId: string, candidateMediaType?: "image" | "gif" | "video" | "audio") {
    this.assetCommands.push(["impact", assetId, candidateMediaType]);
    return {
      assetId,
      usage: { assetId, totalUsageCount: 0, usages: [] },
      canDelete: true,
      requiresConfirmation: false,
      warnings: []
    };
  }

  async deleteAsset(assetId: string) { this.assetCommands.push(["delete", assetId]); }

  async getDiagnosticsWorkspace() {
    return { problems: [], events: [], rawLogs: [] };
  }

  async getConfigurationBackupSummary() {
    return {
      state: "ready" as const,
      appVersion: "0.0.0",
      schemaVersion: 4,
      configurationRecordCount: 12,
      assetCount: 3,
      totalAssetBytes: 2048,
      dataDirectory: "C:/Users/James/.stream-jams/data",
      assetDirectory: "C:/Users/James/.stream-jams/assets",
      logLevel: "INFO",
      logRetentionHours: 48,
      secretExclusions: ["Provider credentials", "Overlay route keys"],
      blockers: []
    };
  }

  async openDataFolder() {
    this.maintenanceCommands.push("open-data-folder");
    return { dataDirectory: "C:/Users/James/.stream-jams/data" };
  }

  async clearOldLogs() {
    this.maintenanceCommands.push("clear-old-logs");
    if (this.failLogCleanup) throw new Error("Log directory permission denied");
    return { deletedCount: 3 };
  }
}

function alertSetOverview() {
  return {
    id: "set-default",
    name: "Default",
    active: true,
    starter: true,
    starterReviewState: "pending" as const,
    enabledAlertCount: 0,
    profileUsage: [
      { id: "landscape" as const, enabledAlertCount: 0, playableAlertCount: 0, blockerCount: 0, warningCount: 0 },
      { id: "vertical" as const, enabledAlertCount: 0, playableAlertCount: 0, blockerCount: 0, warningCount: 0 }
    ],
    validationIssues: [],
    outputs: []
  };
}

function alertInventoryRow() {
  return {
    id: "alert-follow",
    parentAlertId: null,
    setId: "set-default",
    providerKind: "twitch" as const,
    eventType: "follow" as const,
    name: "New follower",
    kind: "default" as const,
    enabled: false,
    reviewState: "needs-review" as const,
    targetProfileIds: ["landscape" as const],
    previewText: "Thanks for following, {actor.displayName}!"
  };
}

function alertSetActivationImpact() {
  return {
    currentActiveSetId: "set-default",
    replacingActiveSetName: null,
    enabledAlertCount: 0,
    affectedTargetProfileIds: ["landscape" as const],
    affectedEventTypes: [],
    blockers: [],
    warnings: []
  };
}
