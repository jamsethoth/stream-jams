export type { AppVersion } from "./version.js";
export { createAppVersion } from "./version.js";

export type {
  CorrelationId,
  Logger,
  LogContext,
  LogLevel,
  LogSettings,
  LogSettingsUpdate,
  ProcessingId
} from "./diagnostics/logging.js";
export {
  defaultLogSettings,
  logContextSchema,
  logLevelSchema,
  logSettingsSchema,
  logSettingsUpdateSchema
} from "./diagnostics/logging.js";
export type { ExceptionSerializationLimits, SerializedException } from "./diagnostics/serialized-exception.js";
export {
  defaultExceptionSerializationLimits,
  serializeException,
  serializedExceptionSchema
} from "./diagnostics/serialized-exception.js";
export type * from "./diagnostics/repository.js";

export type * from "./config/types.js";
export type { ConfigStore } from "./config/config-store.js";
export {
  desktopConfigSchema,
  desktopConfigUpdateSchema,
  appConfigSchema,
  appConfigUpdateSchema,
  appServerConfigSchema,
  appStorageConfigSchema
} from "./config/schemas.js";

export type * from "./auth/management-session-service.js";

export type * from "./audio/types.js";
export type * from "./audio/audio-envelope.js";
export { resolveAudioEnvelope } from "./audio/audio-envelope.js";
export type { AudioDeviceCapability, AudioRouteStatus, AudioOutputStatus } from "./audio/schemas.js";
export type { AudioOutputRouteRepository } from "./audio/audio-output-route-repository.js";
export { resolveAudioDestinations } from "./audio/resolve-audio-destinations.js";
export { resolveAlertAudio } from "./audio/resolve-alert-audio.js";
export { findExactUniqueLabelMatch } from "./local-outputs/exact-label-match.js";
export type { AutomaticBindingState, ExactLabelMatch } from "./local-outputs/exact-label-match.js";
export {
  alertAudioOutputsSchema,
  audioRouteIdSchema,
  explicitAudioDeviceIdSchema,
  audioOutputDeviceSchema,
  audioOutputRouteSchema,
  audioOutputRouteCreateSchema,
  audioOutputRoutePatchSchema,
  audioOutputRouteTestSchema,
  resolvedAudioLayerSchema,
  resolvedAlertAudioSchema,
  audioDestinationSchema,
  deviceAudioBatchSchema,
  deviceAudioResultSchema,
  audioDeviceCapabilitySchema,
  audioRouteStatusSchema,
  audioOutputStatusSchema
} from "./audio/schemas.js";

export type * from "./alerts/types.js";
export type { ChannelPointRewardSelection } from "./alerts/channel-point-reward-selection.js";
export {
  channelPointRewardIdsSchema,
  channelPointRewardSelectionSchema,
  channelPointRewardSelectionsMayOverlap,
  readChannelPointRewardSelection,
  replaceChannelPointRewardSelection
} from "./alerts/channel-point-reward-selection.js";
export type * from "./alerts/text-style.js";
export { alertTextWarpSchema, createDefaultTextWarp, evaluateTextWarp, insertTextWarpSplit, removeTextWarpSplit } from "./alerts/text-warp.js";
export type { AlertTextWarp } from "./alerts/text-warp.js";
export {
  alertFontPresets,
  alertFontWeights,
  alertShadowStyleSchema,
  alertTextBoxStyleSchema,
  alertTextStyleLimits,
  alertTextStyleSchema,
  compatibilityAlertTextBoxStyle,
  compatibilityAlertTextStyle,
  defaultOptionalAlertShadow,
  rgbaColorSchema
} from "./alerts/text-style.js";
export type * from "./alerts/repository.js";
export type * from "./alerts/alert-service.js";
export type * from "./alerts/condition-evaluator.js";
export { DefaultAlertConditionEvaluator } from "./alerts/condition-evaluator.js";
export type * from "./alerts/alert-matcher.js";
export { DefaultAlertMatcher } from "./alerts/alert-matcher.js";
export type * from "./alerts/alert-resolver.js";
export { AlertVariantSelectionError, DefaultAlertResolver, createAlertTemplateContext } from "./alerts/alert-resolver.js";
export type * from "./alerts/alert-layer-instruction.js";
export { buildAlertLayerInstruction } from "./alerts/alert-layer-instruction.js";
export type * from "./alerts/variation-authoring.js";
export type { AlertVariationPriorityAssignment } from "./alerts/variation-authoring.js";
export {
  areAlertPriorityGroupsEqual,
  buildAlertPriorityGroups,
  chooseWeightedAlertVariation,
  createNormalizedAlertSampleEvent,
  evaluateAlertVariationSample,
  formatAlertConditionSummary,
  getAlertConditionFieldDefinitions,
  moveAlertPriorityGroup,
  moveAlertVariationToPriorityGroup,
  normalizeAlertPriorityGroups,
  projectAlertVariationSelection,
  validateAuthoredAlertConditions
} from "./alerts/variation-authoring.js";
export {
  AlertCollectionNotFoundError,
  LastActiveAlertCollectionError,
  AlertRuleNotFoundError,
  AlertVariantIdConflictError,
  AlertVariantNotFoundError,
  LastAlertVariantError,
  DefaultAlertService,
  createAlertCollectionInputSchema,
  createAlertRuleInputSchema,
  createAlertVariantInputSchema,
  updateAlertCollectionInputSchema,
  updateAlertRuleInputSchema,
  updateAlertVariantInputSchema
} from "./alerts/alert-service.js";
export {
  alertActivationStateSchema,
  alertCollectionSchema,
  alertConditionSchema,
  alertEventTypeSchema,
  alertRuleExternalIdentityIssue,
  alertRuleSchema,
  alertSourceEventSchema,
  alertTtsConfigSchema,
  alertVariantSchema,
  externalAlertEventSchema,
  externalAlertIdentitySchema,
  streamEventTypeSchema
} from "./alerts/schemas.js";

export type * from "./assets/types.js";
export type * from "./playback/media-duration.js";
export {
  collectAlertDurationAssetIds,
  collectEffectDurationAssetIds,
  resolveAlertLayerDurationMs,
  resolveMediaDuration
} from "./playback/media-duration.js";
export type * from "./assets/repository.js";
export type * from "./assets/asset-validator.js";
export type * from "./assets/media-import-pipeline.js";
export { DefaultAssetValidator, defaultAssetValidationPolicy, normalizeAssetMimeType } from "./assets/asset-validator.js";
export { DefaultMediaImportPipeline, InvalidMediaImportError } from "./assets/media-import-pipeline.js";
export { assetMediaTypeSchema, assetRecordSchema, assetValidationResultSchema } from "./assets/schemas.js";

export type * from "./events/types.js";
export { alertEventTypes, canonicalAlertEventTypes, externalAlertEventType, streamEventTypes } from "./events/types.js";
export type { CanonicalAlertEventType } from "./events/types.js";
export type { SubscriptionTier } from "./events/schemas.js";
export {
  channelPointRedemptionEventSchema,
  cheerEventSchema,
  communityGiftEventSchema,
  externalStreamEventSchema,
  followEventSchema,
  giftSubscriptionEventSchema,
  goalBeginEventSchema, goalProgressEventSchema, goalEndEventSchema,
  hypeTrainEndEventSchema,
  hypeTrainProgressEventSchema,
  hypeTrainStartEventSchema,
  ingestProviderIdSchema,
  normalizedStreamEventSchema,
  pollChoiceSchema,
  pollEndEventSchema,
  pollProgressEventSchema,
  pollStartEventSchema,
  predictionEndEventSchema,
  predictionLockEventSchema,
  predictionOutcomeSchema,
  predictionProgressEventSchema,
  predictionStartEventSchema,
  raidEventSchema,
  resubscriptionEventSchema,
  sourcePlatformIdSchema,
  streamOfflineEventSchema,
  streamOnlineEventSchema,
  streamerBotSubscriptionSelectionSchema,
  subscriptionEventSchema,
  subscriptionTierSchema
} from "./events/schemas.js";

export type * from "./event-bus/types.js";
export { eventBusReplayAgeDefaultSeconds, eventBusReplayAgeMaxSeconds } from "./event-bus/types.js";
export { twitchCorrelationKey } from "./event-bus/correlation.js";
export { eventBusActivityViewSchema, eventBusSettingsSchema, externalEventPayloadMaxBytes, externalEventPayloadSchema } from "./event-bus/schemas.js";
export type { EventBusActivityView, EventBusSettings } from "./event-bus/schemas.js";
export type { EventTriggerMatch, EventTriggerSelector } from "./event-bus/selector.js";
export { canonicalEventForSelector, eventTriggerMatchSchema, eventTriggerSelectorIdentity, eventTriggerSelectorSchema, matchSelector } from "./event-bus/selector.js";

export type * from "./overlay-modules/types.js";
export type { OverlayModulePresentation } from "./overlay-modules/presentation.js";
export type * from "./timers/types.js";
export type * from "./timers/repository.js";
export {
  timerCommandResultSchema,
  timerDefinitionSchema,
  timerDefinitionInputSchema,
  timerDefinitionSnapshotSchema,
  timerOverlayCardSchema,
  timerProfileDimensions,
  timerRunStateSchema,
  timerStackProjectionSchema,
  timerStackRegionSchema,
  timersOverlayModuleConfigSchema
} from "./timers/schemas.js";
export { overlayModulePresentationSchema } from "./overlay-modules/presentation.js";
export { compareTimerRuns, formatTimerRemaining, projectTimerStack } from "./timers/projection.js";
export { upgradeTimersConfig, legacyTimerAppearance, InvalidTimersConfigError } from "./timers/config-upgrade.js";
export { defaultTimerShadow, resolveTimerOutputGeometry, timerOverflowGeometry } from "./timers/output-geometry.js";
export type { TimerOutputGeometry } from "./timers/output-geometry.js";
export { timerAppearanceSchema, timerProfileSchema } from "./timers/schemas.js";
export { timersOverlayModuleDefinition } from "./timers/module-definition.js";
export { surfaceLayerSchema, surfaceLayersSchema, surfaceConfigurationSchema, surfaceConfigurationUpdateSchema, reconcileSurfaceLayers, validateSurfaceOrder } from "./overlay-modules/surface-configuration.js";
export type { SurfaceLayer, SurfaceConfiguration, SurfaceConfigurationUpdate, SurfaceRepository } from "./overlay-modules/surface-configuration.js";
export { visualRecipientKeySchema } from "./overlays/visual-recipient.js";
export type { VisualRecipientKey } from "./overlays/visual-recipient.js";
export { playbackTimingSchema } from "./overlays/playback-timing.js";
export type { PlaybackTiming } from "./overlays/playback-timing.js";
export { overlayPlaybackFailureSchema, overlayPlaybackFailureStageSchema } from "./overlays/playback-failure.js";
export type { OverlayPlaybackFailure, OverlayPlaybackFailureStage } from "./overlays/playback-failure.js";
export { prepareTimedMedia, TimedMediaPreparationError } from "./audio/prepare-timed-media.js";
export { prepareMediaAtStart } from "./audio/prepare-media-at-start.js";
export type { TimedMediaElement } from "./audio/prepare-timed-media.js";
export { desktopModuleSyncSchema, desktopVisualInstructionSchema, desktopVisualAssetSchema, desktopVisualBatchSchema, desktopVisualCommandSchema, desktopVisualReplySchema, desktopVisualRendererRequestSchema, desktopVisualRendererReplySchema, privateDesktopVisualBatchSchema, privateDesktopModuleSyncSchema, privateDesktopVisualCommandSchema, privateDesktopMusicArtworkUrl, visualMediaType } from "./overlays/desktop-visual-transport.js";
export type { DesktopModuleSync, DesktopVisualBatch, DesktopVisualAsset, DesktopVisualCommand, DesktopVisualReply, PrivateDesktopVisualBatch, PrivateDesktopModuleSync, PrivateDesktopMusicArtwork, PrivateDesktopVisualCommand, DesktopOverlayTransport, DesktopVisualRendererRequest, DesktopVisualRendererReply } from "./overlays/desktop-visual-transport.js";
export { VisualRecipientLedger } from "./overlays/visual-recipient-ledger.js";
export { selectedDesktopDisplaySchema, desktopOverlayDiagnosticSchema, desktopOverlayStatusSchema, retiredOutputAttemptSchema, surfaceSettingsViewSchema } from "./overlays/desktop-overlay-status.js";
export type { SelectedDesktopDisplay, DesktopOverlayDiagnostic, DesktopOverlayStatus, RetiredOutputAttempt, SurfaceSettingsView, DesktopBindingState } from "./overlays/desktop-overlay-status.js";
export type { AlertsOverlayModuleConfig } from "./overlay-modules/module-definition.js";
export { alertsOverlayModuleConfigSchema, alertsOverlayModuleDefinition } from "./overlay-modules/module-definition.js";
export type { OverlayModuleRegistry } from "./overlay-modules/module-registry.js";
export { StaticOverlayModuleRegistry, createDefaultOverlayModuleRegistry, listUnifiedOverlayModuleIds, listDesktopOverlayModuleIds } from "./overlay-modules/module-registry.js";
export type { OverlayModuleConfigRepository, OverlayModuleConfigService, SaveOverlayModuleConfigInput } from "./overlay-modules/module-config-service.js";
export { DefaultOverlayModuleConfigService, InMemoryOverlayModuleConfigRepository, InvalidOverlayModuleConfigError, UnknownOverlayModuleError } from "./overlay-modules/module-config-service.js";
export type { OverlayCompositionService, OverlayModuleRuntime, OverlayModuleSnapshotRequest } from "./overlay-modules/overlay-composition-service.js";
export { DefaultOverlayCompositionService, InvalidOverlayModuleSnapshotError } from "./overlay-modules/overlay-composition-service.js";
export {
  overlayModuleConfigSchema,
  overlayModuleDefinitionSchema,
  overlayModuleRendererDefinitionSchema,
  overlayModuleWizardDefinitionSchema,
  overlayModuleWizardFieldSchema,
  overlayModuleWizardStepSchema
} from "./overlay-modules/schemas.js";

export type * from "./overlays/types.js";
export {
  moduleOverlayPath,
  moduleOverlayWebSocketPath,
  unifiedOverlayPath,
  unifiedOverlayWebSocketPath
} from "./overlays/types.js";
export type * from "./overlays/overlay-access-service.js";
export {
  moduleOutputRequestSchema,
  overlayAudioInstructionSchema,
  overlayCompositionSchema,
  overlayInstructionSchema,
  overlayModuleSnapshotSchema,
  overlayTextInstructionSchema,
  overlayVisualInstructionSchema,
  unifiedOutputRequestSchema
} from "./overlays/schemas.js";

export type * from "./playback/types.js";
export { defaultPlaybackSafetyState } from "./playback/types.js";
export type * from "./playback/playback-queue.js";
export { DefaultPlaybackQueue, PlaybackQueueItemNotFoundError } from "./playback/playback-queue.js";
export * from "./playback/operations.js";
export type * from "./playback/cooldown-service.js";
export { DefaultPlaybackCooldownService } from "./playback/cooldown-service.js";
export type * from "./playback/dedupe-service.js";
export { DefaultPlaybackDedupeService } from "./playback/dedupe-service.js";
export {
  playbackQueueItemSchema,
  playbackQueueSnapshotSchema,
  playbackSafetyStateSchema,
  resolvedAlertSchema
} from "./playback/schemas.js";

export type * from "./security/types.js";
export type { Redactor, SecretStore } from "./security/secret-store.js";
export {
  createOverlayKeyInputSchema,
  managementSessionSchema,
  overlayAccessKeySchema,
  secretRefSchema
} from "./security/schemas.js";

export {
  isoDateTimeSchema,
  metadataSchema,
  nonEmptyStringSchema,
  nonNegativeIntegerSchema,
  nullableNonEmptyStringSchema,
  overlayElementLayoutSchema,
  overlayPurposeSchema,
  overlayScopeSchema,
  overlayTargetProfileIdSchema,
  positiveIntegerSchema,
  uuidLikeIdSchema
} from "./shared/schemas.js";

export type * from "./moderation/moderation-service.js";
export type * from "./moderation/repository.js";
export {
  DefaultModerationService,
  InvalidModerationSettingsError,
  normalizeModerationSettings
} from "./moderation/moderation-service.js";
export { defaultModerationSettings, blockedTermReplacement, strippedUrlReplacement } from "./moderation/default-rules.js";

export * from "./management/contracts.js";
export * from "./management/alert-configuration-assessment.js";
export * from "./management/alert-starter-themes.js";
export * from "./management/twitch-reward-catalog.js";

export type * from "./templates/template-renderer.js";
export { DefaultTemplateRenderer } from "./templates/template-renderer.js";
export type * from "./templates/safe-template-renderer.js";
export { SafeTemplateRenderer } from "./templates/safe-template-renderer.js";

export type * from "./tts/types.js";
export type * from "./tts/tts-provider.js";
export type * from "./tts/tts-service.js";
export {
  DefaultTtsService,
  TtsProviderFailureError,
  UnknownTtsProviderError,
  UnsupportedTtsOptionError
} from "./tts/tts-service.js";
export {
  ttsPlaybackInstructionSchema,
  ttsPlaybackModeSchema,
  ttsProviderCapabilitiesSchema,
  ttsProviderConfigRefSchema,
  ttsVoiceSchema
} from "./tts/schemas.js";
export * from "./audio/transport.js";
export * from "./management/alert-document-compatibility.js";
export * from "./audio/media-audio.js";
export * from "./audio/prepare-timed-media.js";
export type * from "./screen-effects/types.js";
export type * from "./screen-effects/repository.js";
export {
  createScreenEffectDocument,
  effectBindingIdentity,
  effectBindingSchema,
  effectTriggerSchema,
  effectSoundSchema,
  effectVariantSchema,
  effectVisualOutputsSchema,
  effectVisualSchema,
  screenEffectDocumentSchema
} from "./screen-effects/schemas.js";
export { chooseWeightedVariant, resolveEffectContent } from "./screen-effects/variant-resolver.js";
export { matchEffectBinding } from "./screen-effects/trigger-matcher.js";
export * from "./screen-effects/effect-queue.js";
export * from "./screen-effects/module-definition.js";
export * from "./screen-effects/authoring.js";
export * from "./screen-effects/effect-queue.js";
export * from "./screen-effects/sets.js";

export { playbackTimingDiagnosticsSchema, playbackTimingMilestoneSchema, type PlaybackTimingDiagnostics, type PlaybackTimingMilestone } from "./diagnostics/playback-timing-diagnostics.js";
export { monitorMediaProgress } from "./audio/media-progress.js";
export * from "./assets/media-reference.js";
export * from "./assets/desktop-media-asset.js";
export * from "./timers/event-rules.js";
export type * from "./music/types.js";
export * from "./music/schemas.js";
export * from "./shared/box-shadow.js";
export * from "./music/component-layout.js";
export { pearCertificateFingerprintSchema, pearConfigurationSchema, pearTrustedCertificateSchema, type PearConfiguration, type PearTrustedCertificate } from "./music/pear-configuration.js";
export * from "./music/management.js";
export * from "./music/module-definition.js";
export * from "./music/projection.js";
export * from "./music/output-geometry.js";
export * from "./music/asset-references.js";
export type * from "./videos/types.js";
export * from "./videos/schemas.js";
export * from "./videos/layout.js";
export * from "./videos/config-upgrade.js";
export * from "./videos/placement-geometry.js";
export { videosModuleDefinition } from "./videos/module-definition.js";

export * from "./management/local-websocket-connection.js";
export { moduleMuteStateSchema } from "./playback/schemas.js";
export { defaultModuleMuteState, type ModuleMuteState, type MutablePlaybackModuleId } from "./playback/types.js";

export type * from "./data-overlays/types.js";
export * from "./data-overlays/schemas.js";
export * from "./data-overlays/limits.js";
export * from "./data-overlays/goals.js";
export * from "./data-overlays/formatting.js";
export * from "./data-overlays/projection.js";
export * from "./data-overlays/module-definition.js";
export * from "./data-overlays/repository.js";
export * from "./data-overlays/value-service.js";
export * from "./data-overlays/template-schemas.js";
export * from "./data-overlays/template-starters.js";
export * from "./data-overlays/template-service.js";

export { manualEventSubmissionSchema, manualEventActionSchema, manualEventActionMaxBytes } from "./event-bus/manual-submission.js";
export type * from "./event-bus/manual-submission.js";

export { outputCanvasSchema, sceneOutputCanvas, moduleOutputCanvas, type OutputCanvas } from "./overlay-modules/output-canvas.js";
export { classifyRetiredOverlayOutput, isOrdinaryOverlayOutput, overlayOfflineFallback } from "./overlays/public-output.js";
export type { RetiredOverlayOutputKind } from "./overlays/public-output.js";
