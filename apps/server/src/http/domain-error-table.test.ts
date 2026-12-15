import { z } from "zod";
import { describe, expect, it, vi } from "vitest";
import {
  DataOverlayError,
  InvalidMediaImportError,
  InvalidModerationSettingsError,
  InvalidOverlayModuleConfigError,
  ScreenEffectSetError,
  TtsProviderFailureError,
  UnknownOverlayModuleError,
  UnknownTtsProviderError,
  UnsupportedTtsOptionError
} from "@stream-jams/core";
import { createBaseServerApp } from "../app.js";
import { domainErrorTable, mapDomainError, mapDomainErrors } from "./domain-error-table.js";
import { HttpResponseError } from "./errors.js";
import { DesktopConfigError } from "../config/desktop-config-service.js";
import { PortUnavailableError, ServerConfigValidationError } from "../config/server-config-service.js";
import { AlertAggregateConflictError } from "../modules/alerts/alert-aggregate-mutation-store.js";
import {
  AlertManagedLiveImpactConfirmationRequiredError,
  AlertRuleForSetNotFoundError,
  AlertSetActivationBlockedError,
  AlertSetActivationConfirmationRequiredError,
  AlertSetDeleteBlockedError,
  AlertSetNameConflictError,
  AlertSetNotFoundError,
  AlertVariationNameConflictError
} from "../modules/alerts/alert-set-management-service.js";
import { AssetLibraryInUseError, AssetLibraryNotFoundError } from "../modules/assets/asset-library-service.js";
import {
  AssetFileChangedError,
  AssetFileNotFoundError,
  AssetPathTraversalError,
  AssetStreamCapacityError
} from "../modules/assets/local-asset-store.js";
import { MediaCapacityError, MediaUnavailableError } from "../modules/assets/local-media-service.js";
import { AudioOutputError } from "../modules/audio/audio-output-error.js";
import { AutomationControlError } from "../modules/automation/automation-control-service.js";
import { AutomationCredentialError } from "../modules/automation/automation-credential-service.js";
import { RuntimeMaintenanceUnavailableError } from "../modules/backup/runtime-maintenance-gate.js";
import { DiagnosticsLimitError } from "../modules/diagnostics/diagnostics-service.js";
import { EventBusInputRejectedError } from "../modules/events/event-bus.js";
import { ManualSubmissionRejectedError } from "../modules/events/manual-event-service.js";
import { MusicSourceNotFoundError } from "../modules/music/music-management-service.js";
import { UnknownOverlayOutputError, UnrecoverableOverlayRouteKeyError } from "../modules/overlays/overlay-output-management-service.js";
import { PlaybackOperationsConflictError, UnknownPlaybackOwnerError } from "../modules/playback/playback-operations-service.js";
import {
  MusicCredentialReplacementUnavailableError,
  ProviderActivationBlockedError,
  ProviderActivationConfirmationRequiredError,
  ProviderRegistrationNotFoundError
} from "../modules/providers/provider-management-service.js";
import {
  EffectBindingUnavailableError,
  EffectDefinitionConflictError,
  EffectDefinitionNotFoundError,
  EffectLiveImpactConfirmationRequiredError,
  EffectTestDisabledError,
  EffectTestVariantUnavailableError
} from "../modules/screen-effects/effect-management-service.js";
import { ActiveTimerDefinitionError, TimerDefinitionNotFoundError } from "../modules/timers/timer-management-service.js";
import { TimerGenerationConflictError } from "../modules/timers/timer-runtime-coordinator.js";
import { TimerDefinitionReferenceError } from "../modules/timers/sqlite-timer-definition-repository.js";
import { VideoQueueConflictError } from "../modules/videos/video-queue-repository.js";
import { VideoQueueCommandError } from "../modules/videos/video-queue-service.js";
import { RetiredVideoTestError, VideoScopeError } from "../modules/videos/video-request-intake.js";

type Scope = keyof typeof domainErrorTable;

// Impact and snapshot payloads are copied through unchanged, so a marker object is enough.
const impact = { marker: "impact" } as never;
const snapshot = { marker: "snapshot" } as never;
const zodError = (() => {
  const result = z.object({ name: z.string() }).safeParse({});
  if (result.success) throw new Error("expected a ZodError");
  return result.error;
})();
const providerMaintenance = '{"error":{"code":"PROVIDER_MAINTENANCE_ACTIVE","message":"Provider changes are unavailable during restore or shutdown. Wait for maintenance to finish, then retry."}}';
const mediaCapacity = '{"error":{"code":"MEDIA_CAPACITY","message":"Media unavailable: capacity exhausted. Close unused previews or wait for playback to finish, then retry."}}';
const mediaStreamCapacity = '{"error":{"code":"MEDIA_STREAM_CAPACITY","message":"Media stream capacity exhausted"}}';
const assetFileNotFound = '{"error":{"code":"ASSET_FILE_NOT_FOUND","message":"Asset file not found"}}';
const mediaUnavailable = '{"error":{"code":"MEDIA_UNAVAILABLE","message":"Media reference unavailable"}}';
const overlayAssetNotFound = '{"error":{"code":"OVERLAY_ASSET_NOT_FOUND","message":"Overlay asset not found"}}';
const providerNotFound = '{"error":{"code":"PROVIDER_REGISTRATION_NOT_FOUND","message":"The selected provider registration no longer exists. Refresh the provider list and try again."}}';

// Each body is the exact JSON the route sent before the table existed, key order included.
const cases: readonly (readonly [Scope, unknown, number, string])[] = [
  ["global", new AudioOutputError(409, "AUDIO_ROUTE_IN_USE", "Route in use.", "Reassign it.", ["route-1"]),
    409, '{"error":{"code":"AUDIO_ROUTE_IN_USE","message":"Route in use.","nextStep":"Reassign it.","routeIds":["route-1"],"references":[],"owners":[]}}'],
  ["global", new HttpResponseError(409, "EXPECTED_CONFLICT", "The request conflicts."),
    409, '{"error":{"code":"EXPECTED_CONFLICT","message":"The request conflicts."}}'],
  ["global", Object.assign(new Error("Unsupported Media Type"), { code: "FST_ERR_CTP_INVALID_MEDIA_TYPE" }),
    415, '{"error":{"code":"UNSUPPORTED_MEDIA_TYPE","message":"Use application/json for requests with a body, or omit Content-Type for empty requests."}}'],

  ["alert-test", new ManualSubmissionRejectedError("forbidden", "ref_1"),
    422, '{"error":{"code":"MANUAL_SUBMISSION_REJECTED","message":"Manual submission was rejected. Review its action, permissions and references before submitting again.","id":"ref_1"}}'],
  ["alert-test", zodError, 400, '{"error":{"code":"INVALID_ALERT_RULE_REQUEST","message":"Invalid alert rule request"}}'],

  ["alert-sets", new AlertSetNotFoundError("set-1"),
    404, '{"error":{"code":"ALERT_SET_NOT_FOUND","message":"The selected alert set or alert no longer exists. Refresh the alert set and try again."}}'],
  ["alert-sets", new AlertRuleForSetNotFoundError("rule-1"),
    404, '{"error":{"code":"ALERT_SET_NOT_FOUND","message":"The selected alert set or alert no longer exists. Refresh the alert set and try again."}}'],
  ["alert-sets", new AlertSetNameConflictError("Main"),
    409, '{"error":{"code":"ALERT_SET_NAME_CONFLICT","message":"Choose a different name; alert set names must be unique."}}'],
  ["alert-sets", new AlertVariationNameConflictError("rule-1", "Loud"),
    409, '{"error":{"code":"ALERT_VARIATION_NAME_CONFLICT","message":"Choose a different name; variations for the same alert must be unique."}}'],
  ["alert-sets", new AlertSetActivationBlockedError("set-1", impact),
    409, '{"error":{"code":"ALERT_SET_ACTIVATION_BLOCKED","message":"Alert set \\"set-1\\" has activation blockers"},"impact":{"marker":"impact"}}'],
  ["alert-sets", new AlertSetActivationConfirmationRequiredError("set-1", impact),
    409, '{"error":{"code":"ALERT_SET_ACTIVATION_CONFIRMATION_REQUIRED","message":"Alert set \\"set-1\\" activation requires warning confirmation"},"impact":{"marker":"impact"}}'],
  ["alert-sets", new AlertSetDeleteBlockedError("set-1", "active"),
    409, '{"error":{"code":"ACTIVE_ALERT_SET_DELETE_BLOCKED","message":"Activate another alert set before deleting this one"}}'],
  ["alert-sets", new AlertSetDeleteBlockedError("set-1", "only-set"),
    409, '{"error":{"code":"ONLY_ALERT_SET_DELETE_BLOCKED","message":"At least one alert set must remain"}}'],
  ["alert-sets", new AlertManagedLiveImpactConfirmationRequiredError("alert-1"),
    409, '{"error":{"code":"ALERT_LIVE_IMPACT_CONFIRMATION_REQUIRED","message":"Changing alert \\"alert-1\\" can affect active live output. Review the impact and confirm before continuing."}}'],
  ["alert-sets", new AlertAggregateConflictError("alert rule", "rule-1"),
    409, '{"error":{"code":"ALERT_CONFIGURATION_CHANGED","message":"This alert set changed while your change was being saved. Refresh it and try again."}}'],

  ["assets", new AssetLibraryNotFoundError("asset-1"),
    404, '{"error":{"code":"ASSET_NOT_FOUND","message":"The selected asset no longer exists. Refresh the asset library and try again."}}'],
  ["assets", new AssetLibraryInUseError({ assetId: "asset-1", owners: [] } as never),
    409, '{"error":{"code":"ASSET_IN_USE","message":"This asset is still in use. Reassign the listed Alerts and Screen Effects before deleting it."},"impact":{"assetId":"asset-1","owners":[]}}'],
  ["asset-repair", new AssetLibraryNotFoundError("asset-1"), 404, '{"error":{"code":"ASSET_NOT_FOUND","message":"Asset \\"asset-1\\" was not found"}}'],

  ["asset-file", new AssetFileChangedError(), 409, '{"error":{"code":"ASSET_FILE_CHANGED","message":"Asset file changed since import"}}'],
  ["asset-file", new AssetStreamCapacityError(), 503, mediaStreamCapacity],
  ["asset-file", new AssetPathTraversalError("../secret"), 400, '{"error":{"code":"ASSET_STORAGE_PATH_INVALID","message":"Asset storage path is invalid"}}'],
  ["asset-file", new MediaCapacityError(), 503, mediaCapacity],
  ["asset-file", new AssetFileNotFoundError("secret.png"), 404, assetFileNotFound],
  ["asset-file", new MediaUnavailableError(), 404, assetFileNotFound],

  ["asset-import", new InvalidMediaImportError("Unsupported media type"), 400, '{"error":{"code":"INVALID_ASSET_IMPORT","message":"Unsupported media type"}}'],

  ["asset-preview", new MediaCapacityError(), 503, mediaCapacity],
  ["asset-preview", new MediaUnavailableError(), 404, '{"error":{"code":"MEDIA_PREVIEW_UNAVAILABLE","message":"Preview unavailable. Reselect the asset and retry."}}'],

  ["audio-outputs", new RuntimeMaintenanceUnavailableError("busy"),
    409, '{"error":{"code":"AUDIO_MAINTENANCE_ACTIVE","message":"Audio changes and tests are temporarily unavailable during maintenance or shutdown.","nextStep":"Wait for maintenance to finish or restart the app, then retry.","routeIds":[],"references":[],"owners":[]}}'],

  ["automation", new AutomationControlError(403, "AUTOMATION_SCOPE_REQUIRED", "Missing scope."),
    403, '{"error":{"code":"AUTOMATION_SCOPE_REQUIRED","message":"Missing scope."}}'],
  ["automation", zodError,
    400, '{"error":{"code":"AUTOMATION_INVALID_INPUT","message":"Invalid automation command. Refresh the connection and check action settings."}}'],
  ["automation", new TimerGenerationConflictError(),
    409, '{"error":{"code":"AUTOMATION_STATE_CONFLICT","message":"The target changed. Refresh before issuing another command."}}'],
  ["automation", new PlaybackOperationsConflictError("Queue changed", snapshot),
    409, '{"error":{"code":"AUTOMATION_STATE_CONFLICT","message":"The target changed. Refresh before issuing another command."}}'],
  ["automation", new RuntimeMaintenanceUnavailableError("busy"),
    409, '{"error":{"code":"AUTOMATION_MAINTENANCE_ACTIVE","message":"Configuration maintenance is active. Wait and refresh."}}'],
  ["automation", new UnknownPlaybackOwnerError("videos"), 404, '{"error":{"code":"AUTOMATION_MODULE_NOT_FOUND","message":"Playback module not found."}}'],

  ["automation-pairing", new RuntimeMaintenanceUnavailableError("busy"),
    409, '{"error":{"code":"AUTOMATION_MAINTENANCE_ACTIVE","message":"Configuration maintenance is active. Wait and refresh."}}'],
  ["automation-pairing", new AutomationCredentialError(429, "AUTOMATION_PAIRING_LIMIT", "Too many pending pairing requests"),
    429, '{"error":{"code":"AUTOMATION_PAIRING_LIMIT","message":"Too many pending pairing requests"}}'],
  ["automation-pairing", zodError, 400, '{"error":{"code":"AUTOMATION_INVALID_INPUT","message":"Invalid automation input"}}'],

  ["data-overlays", new DataOverlayError("NOT_FOUND", "Value not found"),
    404, '{"error":{"code":"DATA_NOT_FOUND","message":"Value not found","references":[],"currentValue":null}}'],
  ["data-overlays", new DataOverlayError("REFERENCED", "Value is in use", ["Canvas"], { id: "value-1" } as never),
    409, '{"error":{"code":"DATA_REFERENCED","message":"Value is in use","references":["Canvas"],"currentValue":{"id":"value-1"}}}'],
  ["data-overlays", new RuntimeMaintenanceUnavailableError("busy"),
    409, '{"error":{"code":"DATA_MAINTENANCE_ACTIVE","message":"Data changes are unavailable during maintenance or shutdown."}}'],
  ["data-overlays", new TypeError("Invalid value"), 400, '{"error":{"code":"INVALID_DATA_REQUEST","message":"Invalid data request"}}'],
  ["data-overlays", zodError, 400, '{"error":{"code":"INVALID_DATA_REQUEST","message":"Invalid data request"}}'],

  ["desktop-config", new DesktopConfigError(409, "DESKTOP_CONFIG_BUSY", "Try again."), 409, '{"error":{"code":"DESKTOP_CONFIG_BUSY","message":"Try again."}}'],

  ["diagnostics", new DiagnosticsLimitError(500),
    400, '{"error":{"code":"INVALID_DIAGNOSTICS_LIMIT","message":"Diagnostics limit must be a positive integer no greater than 500"}}'],
  ["diagnostics", Object.assign(new Error("Too many"), { name: "DiagnosticsLimitError" }),
    400, '{"error":{"code":"INVALID_DIAGNOSTICS_LIMIT","message":"Too many"}}'],

  ["manual-events", new EventBusInputRejectedError("EVENT_RETIRED", "Retired.", "retired"), 410, '{"error":{"code":"EVENT_RETIRED","message":"Retired."}}'],
  ["manual-events", new EventBusInputRejectedError("EVENT_INVALID", "Invalid."), 422, '{"error":{"code":"EVENT_INVALID","message":"Invalid."}}'],
  ["manual-events", new ManualSubmissionRejectedError("forbidden", "ref_3"),
    422, '{"error":{"code":"MANUAL_SIMULATION_REJECTED","message":"Manual submission was rejected. Review its action, permissions and references before submitting again. Reference ref_3."}}'],

  ["media", new MediaCapacityError(), 503, mediaCapacity],
  ["media", new AssetStreamCapacityError(), 503, mediaStreamCapacity],
  ["media", new MediaUnavailableError(), 404, mediaUnavailable],
  ["media", new AssetFileNotFoundError("secret.png"), 404, mediaUnavailable],
  ["media", new AssetFileChangedError(), 404, mediaUnavailable],
  ["media", new AssetPathTraversalError("../secret"), 404, mediaUnavailable],

  ["moderation", new InvalidModerationSettingsError(), 400, '{"error":{"code":"INVALID_MODERATION_SETTINGS","message":"Invalid moderation settings"}}'],
  ["moderation", new RuntimeMaintenanceUnavailableError("busy"),
    409, '{"error":{"code":"CONFIGURATION_MAINTENANCE_ACTIVE","message":"Configuration restore is active. Wait for it to finish, then save again."}}'],

  ["music-reconnect", new MusicSourceNotFoundError(),
    404, '{"error":{"code":"MUSIC_SOURCE_NOT_FOUND","message":"Music source was not found. Refresh the list and retry."}}'],
  ["music-credential", new MusicCredentialReplacementUnavailableError(),
    409, '{"error":{"code":"MUSIC_CREDENTIAL_REPLACEMENT_UNAVAILABLE","message":"This source cannot be paired with Pear Desktop. Refresh the list and retry."}}'],
  ["music-credential", new RuntimeMaintenanceUnavailableError("busy"), 409, providerMaintenance],
  ["music-credential", new ProviderRegistrationNotFoundError("provider-1"), 404, providerNotFound],
  ["music-credential", new ProviderActivationBlockedError(impact),
    409, '{"error":{"code":"PROVIDER_ACTIVATION_BLOCKED","message":"Provider activation is blocked by the active alert configuration"},"impact":{"marker":"impact"}}'],

  ["overlay-assets", new MediaCapacityError(), 503, mediaCapacity],
  ["overlay-assets", new AssetStreamCapacityError(), 503, mediaStreamCapacity],
  ["overlay-assets", new MediaUnavailableError(), 404, overlayAssetNotFound],
  ["overlay-assets", new AssetFileNotFoundError("secret.png"), 404, overlayAssetNotFound],
  ["overlay-assets", new AssetFileChangedError(), 404, overlayAssetNotFound],
  ["overlay-assets", new AssetPathTraversalError("../secret"), 404, overlayAssetNotFound],

  ["overlay-modules", new UnknownOverlayModuleError("alerts"),
    404, '{"error":{"code":"OVERLAY_MODULE_NOT_FOUND","message":"Unknown overlay module \\"alerts\\"","moduleId":"alerts"}}'],
  ["overlay-modules", new InvalidOverlayModuleConfigError("alerts"),
    400, '{"error":{"code":"INVALID_OVERLAY_MODULE_CONFIG","message":"Invalid overlay module config for \\"alerts\\"","moduleId":"alerts"}}'],

  ["overlay-outputs", new UnknownOverlayOutputError({} as never), 404, '{"error":{"code":"OVERLAY_OUTPUT_NOT_FOUND","message":"Overlay output not found"}}'],
  ["overlay-outputs", new UnrecoverableOverlayRouteKeyError("key-1"),
    409, '{"error":{"code":"OVERLAY_ROUTE_KEY_UNRECOVERABLE","message":"Overlay route key is not recoverable"}}'],

  ["playback-operations", new UnknownPlaybackOwnerError("videos"),
    404, '{"error":{"code":"PLAYBACK_MODULE_NOT_FOUND","message":"Playback module \\"videos\\" was not found","moduleId":"videos"}}'],
  ["playback-operations", new PlaybackOperationsConflictError("Queue changed", snapshot),
    409, '{"error":{"code":"PLAYBACK_OPERATION_CONFLICT","message":"Queue changed"},"snapshot":{"marker":"snapshot"}}'],

  ["providers", new RuntimeMaintenanceUnavailableError("busy"), 409, providerMaintenance],
  ["providers", new ProviderRegistrationNotFoundError("provider-1"), 404, providerNotFound],
  ["providers", new ProviderActivationConfirmationRequiredError(impact),
    409, '{"error":{"code":"PROVIDER_ACTIVATION_CONFIRMATION_REQUIRED","message":"Provider activation requires confirmation of its alert impact"},"impact":{"marker":"impact"}}'],

  ["screen-effects", new ScreenEffectSetError("Set exists"), 409, '{"error":{"code":"SCREEN_EFFECT_SET_CONFLICT","message":"Set exists"}}'],
  ["screen-effects", new ManualSubmissionRejectedError("invalid-reference", "ref_2"),
    422, '{"error":{"code":"MANUAL_SUBMISSION_REJECTED","message":"Manual submission was rejected. Review its action, permissions and references before submitting again. Reference ref_2.","id":"ref_2"}}'],
  ["screen-effects", new EffectDefinitionNotFoundError("fx-1"), 404, '{"error":{"code":"SCREEN_EFFECT_NOT_FOUND","message":"Screen Effect \\"fx-1\\" was not found"}}'],
  ["screen-effects", new EffectDefinitionConflictError("fx-1"), 409, '{"error":{"code":"SCREEN_EFFECT_ID_CONFLICT","message":"Screen Effect \\"fx-1\\" already exists"}}'],
  ["screen-effects", new EffectLiveImpactConfirmationRequiredError(),
    409, '{"error":{"code":"SCREEN_EFFECT_LIVE_IMPACT_CONFIRMATION_REQUIRED","message":"Confirm the live impact before changing or testing an enabled Screen Effect"}}'],
  ["screen-effects", new EffectBindingUnavailableError("binding-1"),
    409, '{"error":{"code":"SCREEN_EFFECT_BINDING_UNAVAILABLE","message":"Screen Effect binding \\"binding-1\\" is not currently configured"}}'],
  ["screen-effects", new EffectTestDisabledError("fx-1"),
    409, '{"error":{"code":"SCREEN_EFFECT_DISABLED","message":"Enable Screen Effect \\"fx-1\\" before sending a live test"}}'],
  ["screen-effects", new EffectTestVariantUnavailableError("v-1"),
    409, '{"error":{"code":"SCREEN_EFFECT_VARIANT_UNAVAILABLE","message":"Screen Effect variant \\"v-1\\" is unavailable for live testing"}}'],
  ["screen-effects", new Error("Screen Effect sound asset is unavailable"),
    409, '{"error":{"code":"SCREEN_EFFECT_REFERENCE_UNAVAILABLE","message":"Screen Effect sound asset is unavailable"}}'],
  ["screen-effects", new TypeError("Invalid Screen Effect ID"), 400, '{"error":{"code":"INVALID_SCREEN_EFFECT_REQUEST","message":"Invalid Screen Effect request"}}'],
  ["screen-effects", zodError, 400, '{"error":{"code":"INVALID_SCREEN_EFFECT_REQUEST","message":"Invalid Screen Effect request"}}'],

  ["server-config", new ServerConfigValidationError([]), 400, '{"error":{"code":"INVALID_SERVER_CONFIG_UPDATE","message":"Invalid server config update"}}'],
  ["server-config", new PortUnavailableError("127.0.0.1", 40000),
    409, '{"error":{"code":"PORT_UNAVAILABLE","message":"Port 40000 is not available on 127.0.0.1","host":"127.0.0.1","port":40000}}'],

  ["timers", new RuntimeMaintenanceUnavailableError("busy"),
    409, '{"error":{"code":"TIMER_MAINTENANCE_ACTIVE","message":"Timer commands are unavailable during maintenance or shutdown. Wait for maintenance to finish or restart the app."}}'],
  ["timers", new TimerDefinitionNotFoundError("t-1"), 404, '{"error":{"code":"TIMER_NOT_FOUND","message":"Timer \\"t-1\\" was not found"}}'],
  ["timers", new ActiveTimerDefinitionError("t-1"), 409, '{"error":{"code":"TIMER_ACTIVE","message":"Stop timer \\"t-1\\" before deleting it"}}'],
  ["timers", new TimerDefinitionReferenceError("t-1", "icon", "asset-1", "Timer icon is unavailable"),
    409, '{"error":{"code":"TIMER_REFERENCE_UNAVAILABLE","message":"Timer icon is unavailable"}}'],
  ["timers", new TypeError("Invalid timer ID"), 400, '{"error":{"code":"INVALID_TIMER_REQUEST","message":"Invalid timer request"}}'],
  ["timers", zodError, 400, '{"error":{"code":"INVALID_TIMER_REQUEST","message":"Invalid timer request"}}'],

  ["tts", new UnknownTtsProviderError("voice"), 400, '{"error":{"code":"UNKNOWN_TTS_PROVIDER","message":"Unknown TTS provider \\"voice\\""}}'],
  ["tts", new UnsupportedTtsOptionError("voice", "rate", 2),
    400, '{"error":{"code":"UNSUPPORTED_TTS_OPTION","message":"TTS provider \\"voice\\" does not support rate option \\"2\\""}}'],
  ["tts", new TtsProviderFailureError("voice"),
    502, '{"error":{"code":"TTS_PROVIDER_FAILURE","message":"TTS provider \\"voice\\" failed to create a playback instruction"}}'],

  ["videos", new RetiredVideoTestError(),
    410, '{"error":{"code":"VIDEO_TEST_RETIRED","message":"The isolated Videos test queue was retired. Refresh the live queue and use /videos/live; remove purpose selectors before submitting explicitly."}}'],
  ["videos", new ManualSubmissionRejectedError("forbidden", "ref_4"),
    403, '{"error":{"code":"MANUAL_SUBMISSION_REJECTED","message":"Manual submission was rejected. Review its action, permissions and references before submitting again.","referenceId":"ref_4"}}'],
  ["videos", new ManualSubmissionRejectedError("invalid-action", "ref_5"),
    422, '{"error":{"code":"MANUAL_SUBMISSION_REJECTED","message":"Manual submission was rejected. Review its action, permissions and references before submitting again.","referenceId":"ref_5"}}'],
  ["videos", new VideoScopeError(), 403, '{"error":{"code":"AUTOMATION_SCOPE_REQUIRED","message":"This installation has not been granted this operation."}}'],
  ["videos", zodError, 400, '{"error":{"code":"VIDEO_INVALID_INPUT","message":"Invalid video request. Refresh and try again."}}'],
  ["videos", new VideoQueueConflictError(), 409, '{"error":{"code":"VIDEO_QUEUE_CONFLICT","message":"The video queue changed. Refresh before trying again."}}'],
  ["videos", new VideoQueueCommandError("invalid-order", "Bad order"),
    400, '{"error":{"code":"VIDEO_QUEUE_COMMAND_REJECTED","message":"Bad order","reason":"invalid-order"}}'],
  ["videos", new VideoQueueCommandError("queue-full", "Full"), 429, '{"error":{"code":"VIDEO_QUEUE_COMMAND_REJECTED","message":"Full","reason":"queue-full"}}'],
  ["videos", new VideoQueueCommandError("not-found", "Gone"), 409, '{"error":{"code":"VIDEO_QUEUE_COMMAND_REJECTED","message":"Gone","reason":"not-found"}}']
];

describe("domain error table", () => {
  it.each(cases)("%s maps %s to %i with the existing body", (scope, error, statusCode, json) => {
    const mapped = mapDomainError(error, scope);
    expect(mapped?.statusCode).toBe(statusCode);
    expect(JSON.stringify(mapped?.body)).toBe(json);
  });

  it("has a case for every entry", () => {
    for (const [scope, mappings] of Object.entries(domainErrorTable) as [Scope, typeof domainErrorTable[Scope]][]) {
      const hit = new Set(cases.filter(([caseScope]) => caseScope === scope)
        .map(([, error]) => mappings.findIndex((mapping) => mapping.matches(error))));
      expect([...hit].sort((left, right) => left - right), scope).toEqual(mappings.map((_mapping, index) => index));
    }
  });

  it("leaves unmapped errors and errors of other scopes unanswered", () => {
    expect(mapDomainError(new Error("boom"), "timers")).toBeUndefined();
    expect(mapDomainError(new Error("boom"), "global")).toBeUndefined();
    expect(mapDomainError(new TimerDefinitionNotFoundError("t-1"), "screen-effects")).toBeUndefined();
    expect(mapDomainError(zodError, "alert-sets")).toBeUndefined();
    expect(mapDomainError(new HttpResponseError(409, "WRAPPED", "Wrapped.", { cause: new Error("inner") }), "global")).toBeUndefined();
  });
});

describe("mapDomainErrors on a route", () => {
  const internalError = '{"error":{"code":"INTERNAL_SERVER_ERROR","id":"err_table","message":"A server error occurred. Use the error ID to find details in backend logs."}}';

  function createApp(handler: () => unknown, preHandler?: () => void) {
    const serverErrorLogger = vi.fn();
    const app = createBaseServerApp({
      metadata: { appName: "stream-jams", version: "1.2.3" },
      generateServerErrorId: () => "err_table",
      serverErrorLogger
    });
    app.post("/scoped", preHandler === undefined ? {} : { preHandler: async () => preHandler() },
      mapDomainErrors("timers", async (_request, reply) => {
        reply.header("cache-control", "no-store");
        return handler();
      }));
    return { app, serverErrorLogger };
  }
  const throwing = (thrown: unknown) => () => { throw thrown; };

  it("answers a scoped domain error without logging it and keeps headers set by the handler", async () => {
    const { app, serverErrorLogger } = createApp(throwing(new TimerDefinitionNotFoundError("t-1")));
    const response = await app.inject({ method: "POST", url: "/scoped" });

    expect(response.statusCode).toBe(404);
    expect(response.body).toBe('{"error":{"code":"TIMER_NOT_FOUND","message":"Timer \\"t-1\\" was not found"}}');
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(serverErrorLogger).not.toHaveBeenCalled();
  });

  it("answers a validation error with the scope's 400", async () => {
    const { app } = createApp(throwing(zodError));
    const response = await app.inject({ method: "POST", url: "/scoped" });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: { code: "INVALID_TIMER_REQUEST", message: "Invalid timer request" } });
  });

  it.each([
    ["an unmapped Error", throwing(new Error("sensitive failure detail"))],
    ["a rejected string", throwing("sensitive failure detail")],
    ["a rejected plain object", throwing({ detail: "sensitive failure detail" })],
    ["a response that cannot be serialized", () => ({ value: 1n })]
  ])("passes %s on to the app handler as a logged 500", async (_name, handler) => {
    const { app, serverErrorLogger } = createApp(handler);
    const response = await app.inject({ method: "POST", url: "/scoped" });

    expect(response.statusCode).toBe(500);
    expect(response.body).toBe(internalError);
    expect(serverErrorLogger).toHaveBeenCalledWith(expect.objectContaining({ errorId: "err_table", statusCode: 500, url: "/scoped" }));
  });

  it("leaves a preHandler failure to the app handler even when the scope would map it", async () => {
    const handler = vi.fn();
    const { app, serverErrorLogger } = createApp(handler, () => { throw new TypeError("hook bug"); });
    const response = await app.inject({ method: "POST", url: "/scoped" });

    expect(response.statusCode).toBe(500);
    expect(response.body).toBe(internalError);
    expect(handler).not.toHaveBeenCalled();
    expect(serverErrorLogger).toHaveBeenCalledOnce();
  });

  it("passes a global-table error on to the app handler", async () => {
    const { app, serverErrorLogger } = createApp(throwing(new HttpResponseError(409, "EXPECTED_CONFLICT", "The request conflicts.")));
    const response = await app.inject({ method: "POST", url: "/scoped" });

    expect(response.statusCode).toBe(409);
    expect(response.body).toBe('{"error":{"code":"EXPECTED_CONFLICT","message":"The request conflicts."}}');
    expect(serverErrorLogger).not.toHaveBeenCalled();
  });
});
