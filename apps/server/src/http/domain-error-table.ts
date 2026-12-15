import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  InvalidModerationSettingsError,
  InvalidOverlayModuleConfigError,
  ScreenEffectSetError,
  UnknownOverlayModuleError
} from "@stream-jams/core";
import { HttpResponseError, type HttpErrorBody } from "./errors.js";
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
import { AudioOutputError } from "../modules/audio/audio-output-error.js";
import { AutomationControlError } from "../modules/automation/automation-control-service.js";
import { RuntimeMaintenanceUnavailableError } from "../modules/backup/runtime-maintenance-gate.js";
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

export interface DomainErrorResponse {
  readonly statusCode: number;
  readonly body: { readonly error: HttpErrorBody["error"] | Record<string, unknown> } & Record<string, unknown>;
}

export interface DomainErrorMapping {
  readonly matches: (error: unknown) => boolean;
  readonly respond: (error: never) => DomainErrorResponse;
}

type ErrorClass<T> = abstract new (...args: never[]) => T;

function on<T>(classes: ErrorClass<T> | readonly ErrorClass<T>[], respond: (error: T) => DomainErrorResponse): DomainErrorMapping {
  const list: readonly ErrorClass<T>[] = Array.isArray(classes) ? classes : [classes as ErrorClass<T>];
  return { matches: (error) => list.some((errorClass) => error instanceof errorClass), respond };
}

function when(matches: (error: unknown) => boolean, respond: (error: Error) => DomainErrorResponse): DomainErrorMapping {
  return { matches, respond };
}

// Key order is the response's byte order: code, message, then any extra error fields.
function fail(statusCode: number, error: HttpErrorBody["error"] | Record<string, unknown>, extra: Record<string, unknown> = {}): DomainErrorResponse {
  return { statusCode, body: { error, ...extra } };
}

const isNamedZodError = (error: unknown) => error instanceof Error && error.name === "ZodError";
const isInvalidRequest = (error: unknown) => error instanceof TypeError || isNamedZodError(error);

function isInvalidMediaTypeError(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE";
}

const providerErrors: readonly DomainErrorMapping[] = [
  on(RuntimeMaintenanceUnavailableError, () => fail(409, {
    code: "PROVIDER_MAINTENANCE_ACTIVE",
    message: "Provider changes are unavailable during restore or shutdown. Wait for maintenance to finish, then retry."
  })),
  on(ProviderRegistrationNotFoundError, (error) => fail(404, {
    code: error.code,
    message: "The selected provider registration no longer exists. Refresh the provider list and try again."
  })),
  on<ProviderActivationBlockedError | ProviderActivationConfirmationRequiredError>(
    [ProviderActivationBlockedError, ProviderActivationConfirmationRequiredError],
    (error) => fail(409, { code: error.code, message: error.message }, { impact: error.impact })
  )
];

/**
 * Domain error → HTTP response, per route family, first match wins. A route opts
 * in by wrapping its handler in `mapDomainErrors(scope, handler)`; the app's error
 * handler maps `global`. Errors no entry matches stay logged 500s.
 */
export const domainErrorTable = {
  global: [
    on(AudioOutputError, (error) => fail(error.statusCode, {
      code: error.code, message: error.message, nextStep: error.nextStep,
      routeIds: error.routeIds, references: error.references, owners: error.owners
    })),
    when((error) => error instanceof HttpResponseError && error.cause === undefined, (error) => {
      const known = error as HttpResponseError;
      return fail(known.statusCode, { code: known.code, message: known.safeMessage });
    }),
    when(isInvalidMediaTypeError, () => fail(415, {
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "Use application/json for requests with a body, or omit Content-Type for empty requests."
    }))
  ],
  "alert-test": [
    on(ManualSubmissionRejectedError, (error) => fail(422, { code: "MANUAL_SUBMISSION_REJECTED", message: error.message, id: error.referenceId })),
    when(isNamedZodError, () => fail(400, { code: "INVALID_ALERT_RULE_REQUEST", message: "Invalid alert rule request" }))
  ],
  "alert-sets": [
    on<AlertSetNotFoundError | AlertRuleForSetNotFoundError>([AlertSetNotFoundError, AlertRuleForSetNotFoundError], () => fail(404, {
      code: "ALERT_SET_NOT_FOUND",
      message: "The selected alert set or alert no longer exists. Refresh the alert set and try again."
    })),
    on(AlertSetNameConflictError, () => fail(409, {
      code: "ALERT_SET_NAME_CONFLICT",
      message: "Choose a different name; alert set names must be unique."
    })),
    on(AlertVariationNameConflictError, () => fail(409, {
      code: "ALERT_VARIATION_NAME_CONFLICT",
      message: "Choose a different name; variations for the same alert must be unique."
    })),
    on(AlertSetActivationBlockedError, (error) =>
      fail(409, { code: "ALERT_SET_ACTIVATION_BLOCKED", message: error.message }, { impact: error.impact })),
    on(AlertSetActivationConfirmationRequiredError, (error) =>
      fail(409, { code: "ALERT_SET_ACTIVATION_CONFIRMATION_REQUIRED", message: error.message }, { impact: error.impact })),
    on(AlertSetDeleteBlockedError, (error) => fail(409, {
      code: error.reason === "active" ? "ACTIVE_ALERT_SET_DELETE_BLOCKED" : "ONLY_ALERT_SET_DELETE_BLOCKED",
      message: error.message
    })),
    on(AlertManagedLiveImpactConfirmationRequiredError, (error) => fail(409, { code: error.code, message: error.message })),
    on(AlertAggregateConflictError, (error) => fail(409, {
      code: error.code,
      message: "This alert set changed while your change was being saved. Refresh it and try again."
    }))
  ],
  assets: [
    on(AssetLibraryNotFoundError, () => fail(404, {
      code: "ASSET_NOT_FOUND",
      message: "The selected asset no longer exists. Refresh the asset library and try again."
    })),
    on(AssetLibraryInUseError, (error) => fail(409, {
      code: "ASSET_IN_USE",
      message: "This asset is still in use. Reassign the listed Alerts and Screen Effects before deleting it."
    }, { impact: error.impact }))
  ],
  "asset-repair": [
    on(AssetLibraryNotFoundError, (error) => fail(404, { code: "ASSET_NOT_FOUND", message: error.message }))
  ],
  automation: [
    on(AutomationControlError, (error) => fail(error.statusCode, { code: error.code, message: error.message })),
    when((error) => error instanceof z.ZodError, () => fail(400, {
      code: "AUTOMATION_INVALID_INPUT",
      message: "Invalid automation command. Refresh the connection and check action settings."
    })),
    on<TimerGenerationConflictError | PlaybackOperationsConflictError>([TimerGenerationConflictError, PlaybackOperationsConflictError], () => fail(409, {
      code: "AUTOMATION_STATE_CONFLICT",
      message: "The target changed. Refresh before issuing another command."
    })),
    on(RuntimeMaintenanceUnavailableError, () => fail(409, {
      code: "AUTOMATION_MAINTENANCE_ACTIVE",
      message: "Configuration maintenance is active. Wait and refresh."
    })),
    on(UnknownPlaybackOwnerError, () => fail(404, { code: "AUTOMATION_MODULE_NOT_FOUND", message: "Playback module not found." }))
  ],
  moderation: [
    on(InvalidModerationSettingsError, (error) => fail(400, { code: error.code, message: error.message })),
    on(RuntimeMaintenanceUnavailableError, () => fail(409, {
      code: "CONFIGURATION_MAINTENANCE_ACTIVE",
      message: "Configuration restore is active. Wait for it to finish, then save again."
    }))
  ],
  "music-reconnect": [
    on(MusicSourceNotFoundError, () => fail(404, {
      code: "MUSIC_SOURCE_NOT_FOUND",
      message: "Music source was not found. Refresh the list and retry."
    }))
  ],
  "music-credential": [
    on(MusicCredentialReplacementUnavailableError, (error) => fail(409, {
      code: error.code,
      message: "This source cannot be paired with Pear Desktop. Refresh the list and retry."
    })),
    ...providerErrors
  ],
  "overlay-modules": [
    on(UnknownOverlayModuleError, (error) => fail(404, { code: "OVERLAY_MODULE_NOT_FOUND", message: error.message, moduleId: error.moduleId })),
    on(InvalidOverlayModuleConfigError, (error) =>
      fail(400, { code: "INVALID_OVERLAY_MODULE_CONFIG", message: error.message, moduleId: error.moduleId }))
  ],
  "overlay-outputs": [
    on(UnknownOverlayOutputError, (error) => fail(404, { code: error.code, message: error.message })),
    on(UnrecoverableOverlayRouteKeyError, (error) => fail(409, { code: error.code, message: error.message }))
  ],
  "playback-operations": [
    on(UnknownPlaybackOwnerError, (error) =>
      fail(404, { code: "PLAYBACK_MODULE_NOT_FOUND", message: error.message, moduleId: error.moduleId })),
    on(PlaybackOperationsConflictError, (error) =>
      fail(409, { code: "PLAYBACK_OPERATION_CONFLICT", message: error.message }, { snapshot: error.snapshot }))
  ],
  providers: providerErrors,
  "screen-effects": [
    on(ScreenEffectSetError, (error) => fail(409, { code: "SCREEN_EFFECT_SET_CONFLICT", message: error.message })),
    on(ManualSubmissionRejectedError, (error) => fail(422, {
      code: "MANUAL_SUBMISSION_REJECTED",
      message: `${error.message} Reference ${error.referenceId}.`,
      id: error.referenceId
    })),
    on(EffectDefinitionNotFoundError, (error) => fail(404, { code: "SCREEN_EFFECT_NOT_FOUND", message: error.message })),
    on(EffectDefinitionConflictError, (error) => fail(409, { code: "SCREEN_EFFECT_ID_CONFLICT", message: error.message })),
    on(EffectLiveImpactConfirmationRequiredError, (error) =>
      fail(409, { code: "SCREEN_EFFECT_LIVE_IMPACT_CONFIRMATION_REQUIRED", message: error.message })),
    on(EffectBindingUnavailableError, (error) => fail(409, { code: "SCREEN_EFFECT_BINDING_UNAVAILABLE", message: error.message })),
    on(EffectTestDisabledError, (error) => fail(409, { code: "SCREEN_EFFECT_DISABLED", message: error.message })),
    on(EffectTestVariantUnavailableError, (error) => fail(409, { code: "SCREEN_EFFECT_VARIANT_UNAVAILABLE", message: error.message })),
    // Missing visual, sound and audio-route references have no error class of their own; they match by message.
    when((error) => error instanceof Error && /^Screen Effect (visual asset|sound asset|audio route)/u.test(error.message), (error) =>
      fail(409, { code: "SCREEN_EFFECT_REFERENCE_UNAVAILABLE", message: error.message })),
    when(isInvalidRequest, () => fail(400, { code: "INVALID_SCREEN_EFFECT_REQUEST", message: "Invalid Screen Effect request" }))
  ],
  timers: [
    on(RuntimeMaintenanceUnavailableError, () => fail(409, {
      code: "TIMER_MAINTENANCE_ACTIVE",
      message: "Timer commands are unavailable during maintenance or shutdown. Wait for maintenance to finish or restart the app."
    })),
    on(TimerDefinitionNotFoundError, (error) => fail(404, { code: "TIMER_NOT_FOUND", message: error.message })),
    on(ActiveTimerDefinitionError, (error) => fail(409, { code: "TIMER_ACTIVE", message: error.message })),
    on(TimerDefinitionReferenceError, (error) => fail(409, { code: "TIMER_REFERENCE_UNAVAILABLE", message: error.message })),
    when(isInvalidRequest, () => fail(400, { code: "INVALID_TIMER_REQUEST", message: "Invalid timer request" }))
  ]
} as const satisfies Record<string, readonly DomainErrorMapping[]>;

export type DomainErrorScope = Exclude<keyof typeof domainErrorTable, "global">;

/** The response one table list maps a thrown error to, or undefined when no entry matches. */
export function mapDomainError(error: unknown, scope: keyof typeof domainErrorTable): DomainErrorResponse | undefined {
  const mappings: readonly DomainErrorMapping[] = domainErrorTable[scope];
  return mappings.find((mapping) => mapping.matches(error))?.respond(error as never);
}

/**
 * Wraps a route handler so a domain error it throws is answered from its scope.
 * Only the handler's own work is covered, as the per-route catch blocks did: hook,
 * body-parser and serialization failures, and errors no entry matches, go on to the
 * app's error handler unchanged.
 */
export function mapDomainErrors(scope: DomainErrorScope, handler: (request: FastifyRequest, reply: FastifyReply) => unknown) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    try {
      return await handler(request, reply);
    } catch (error) {
      const mapped = mapDomainError(error, scope);
      if (mapped === undefined) throw error;
      return reply.status(mapped.statusCode).send(mapped.body);
    }
  };
}
