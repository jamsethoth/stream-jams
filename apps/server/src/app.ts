import { registerDataOverlayRoutes, type DataOverlayRouteDependencies } from "./http/routes/data-overlays.js";
import { registerAutomationPairingRoutes, type AutomationPairingRouteDependencies } from "./http/routes/automation-pairing.js";
import { registerAutomationControlRoutes, type AutomationControlRouteDependencies } from "./http/routes/automation-controls.js";
import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import { HttpResponseError } from "./http/errors.js";
import { mapDomainError } from "./http/domain-error-table.js";
import { registerAudioOutputRoutes, type AudioOutputRouteDependencies } from "./http/routes/audio-outputs.js";
import { registerSurfaceSettingsRoutes, type SurfaceSettingsRouteDependencies } from "./http/routes/overlay-surfaces.js";
import { registerAlertRoutes, type AlertRuleRouteDependencies } from "./http/routes/alerts.js";
import { registerAssetRoutes, type AssetRouteDependencies } from "./http/routes/assets.js";
import { registerAssetPreviewRoutes, type AssetPreviewRouteDependencies } from "./http/routes/assets-preview.js";
import { registerConfigRoutes, type ServerConfigRouteDependencies } from "./http/routes/config.js";
import { registerDesktopConfigRoutes, type DesktopConfigRouteDependencies } from "./http/routes/desktop-config.js";
import {
  registerConfigurationBackupRoutes,
  type ConfigurationBackupRouteDependencies
} from "./http/routes/configuration-backup.js";
import { registerDiagnosticsRoutes, type DiagnosticsRouteDependencies } from "./http/routes/diagnostics.js";
import { registerHealthRoutes, type ServerAppMetadata } from "./http/routes/health.js";
import {
  registerManagementSessionRoutes,
  type ManagementSessionRouteDependencies
} from "./http/routes/management-session.js";
import { registerManagementAlertRoutes, type ManagementAlertRouteDependencies } from "./http/routes/management-alerts.js";
import { registerManagementAssetRoutes, type ManagementAssetRouteDependencies } from "./http/routes/management-assets.js";
import { registerManagementDiagnosticsRoutes, type ManagementDiagnosticsRouteDependencies } from "./http/routes/management-diagnostics.js";
import { registerManagementHomeRoutes, type ManagementHomeRouteDependencies } from "./http/routes/management-home.js";
import { registerManagementProviderRoutes, type ManagementProviderRouteDependencies } from "./http/routes/management-providers.js";
import { registerManualEventRoutes } from "./http/routes/manual-events.js";
import { registerMusicManagementRoutes, type MusicManagementRouteDependencies } from "./http/routes/music-management.js";
import { registerModerationRoutes, type ModerationRouteDependencies } from "./http/routes/moderation.js";
import {
  registerOverlayOutputManagementRoutes,
  type OverlayOutputManagementRouteDependencies
} from "./http/routes/overlay-output-management.js";
import { registerOverlayModuleRoutes, type OverlayModuleRouteDependencies } from "./http/routes/overlay-modules.js";
import { registerOverlayRoutes, type OverlayRouteDependencies } from "./http/routes/overlays.js";
import { registerPlaybackRoutes, type PlaybackRouteDependencies } from "./http/routes/playback.js";
import {
  registerPlaybackOperationsRoutes,
  type PlaybackOperationsRouteDependencies
} from "./http/routes/playback-operations.js";
import { registerTtsRoutes, type TtsRouteDependencies } from "./http/routes/tts.js";
import { registerTwitchAuthRoutes, type TwitchAuthRouteDependencies } from "./http/routes/twitch-auth.js";
import { registerTwitchEventSubRoutes, type TwitchEventSubRouteDependencies } from "./http/routes/twitch-eventsub.js";
import {
  registerTwitchRewardCatalogRoutes,
  type TwitchRewardCatalogRouteDependencies
} from "./http/routes/twitch-reward-catalog.js";
import {
  registerStreamerBotSubscriptionRoutes,
  type StreamerBotSubscriptionRouteDependencies
} from "./http/routes/streamerbot-subscriptions.js";
import {
  registerScreenEffectRoutes,
  type ScreenEffectRouteDependencies
} from "./http/routes/screen-effects.js";
import { registerWebShellRoutes, type WebShellRouteDependencies } from "./http/routes/web-shell.js";
import { createRedactor } from "./modules/security/redactor.js";
import { registerTimerRoutes, type TimerRouteDependencies } from "./http/routes/timers.js";
import { registerVideoRoutes, type VideoRouteDependencies } from "./http/routes/videos.js";
import { registerTimerAutomationRoutes, type TimerAutomationRouteDependencies } from "./http/routes/timer-automation.js";
import { registerMusicArtworkRoutes, type MusicArtworkRouteDependencies } from "./http/routes/music-artwork.js";

export interface ServerErrorLogEntry {
  readonly errorId: string;
  readonly requestId: string;
  readonly code: string;
  readonly statusCode: number;
  readonly method: string;
  readonly url: string;
  readonly error: unknown;
}

export interface BaseServerAppOptions {
  readonly metadata: ServerAppMetadata;
  readonly generateServerErrorId?: () => string;
  readonly serverErrorLogger?: (entry: ServerErrorLogEntry) => void;
}

export type ProductionServerAppDependencies = BaseServerAppOptions
  & Partial<Pick<DataOverlayRouteDependencies, "dataOverlayService" | "twitchDataSourceRuntime" | "dataTemplateService">>
  & ServerConfigRouteDependencies
  & DesktopConfigRouteDependencies
  & AudioOutputRouteDependencies
  & SurfaceSettingsRouteDependencies
  & ConfigurationBackupRouteDependencies
  & ManagementSessionRouteDependencies
  & Omit<ManagementHomeRouteDependencies, "preHandlers">
  & Omit<ManagementProviderRouteDependencies, "preHandlers">
  & Partial<Omit<MusicManagementRouteDependencies, "preHandlers">>
  & Omit<ManagementAlertRouteDependencies, "preHandlers">
  & Omit<ManagementAssetRouteDependencies, "preHandlers">
  & Omit<ManagementDiagnosticsRouteDependencies, "preHandlers">
  & ModerationRouteDependencies
  & DiagnosticsRouteDependencies
  & OverlayModuleRouteDependencies
  & OverlayOutputManagementRouteDependencies
  & Omit<OverlayRouteDependencies, "webShellRenderer">
  & AssetRouteDependencies
  & Partial<AssetPreviewRouteDependencies>
  & AlertRuleRouteDependencies
  & PlaybackRouteDependencies
  & PlaybackOperationsRouteDependencies
  & TtsRouteDependencies
  & TwitchAuthRouteDependencies
  & TwitchEventSubRouteDependencies
  & TwitchRewardCatalogRouteDependencies
  & StreamerBotSubscriptionRouteDependencies
  & ScreenEffectRouteDependencies
  & TimerRouteDependencies
  & TimerAutomationRouteDependencies
  & Partial<MusicArtworkRouteDependencies>
  & AutomationPairingRouteDependencies
  & AutomationControlRouteDependencies
  & Partial<Pick<VideoRouteDependencies, "videos">>

  & WebShellRouteDependencies;

export function createBaseServerApp(options: BaseServerAppOptions): FastifyInstance {
  // Shutdown cancels owned playback/media first. Close remaining connections,
  // including fetch-pool sockets that connected without sending an HTTP request.
  const app = Fastify({ logger: false, forceCloseConnections: true });
  registerServerErrorHandler(app, options);
  registerHealthRoutes(app, options.metadata);
  return app;
}

export function createServerApp(dependencies: ProductionServerAppDependencies): FastifyInstance {
  const app = createBaseServerApp(dependencies);

  registerSurfaceSettingsRoutes(app, dependencies);
  registerAudioOutputRoutes(app, dependencies);
  registerDesktopConfigRoutes(app, dependencies);
  const webShellRenderer = registerWebShellRoutes(app, dependencies);
  registerManagementSessionRoutes(app, dependencies);
  const management = { ...dependencies, preHandlers: [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler] };
  if (dependencies.submitManualSimulation !== undefined) registerManualEventRoutes(app, dependencies.submitManualSimulation, management.preHandlers);
  registerManagementHomeRoutes(app, management);
  registerManagementProviderRoutes(app, management);
  if (dependencies.musicPairingService !== undefined) registerMusicManagementRoutes(app, { ...management, musicPairingService: dependencies.musicPairingService });
  registerManagementAlertRoutes(app, management);
  registerManagementAssetRoutes(app, management);
  registerManagementDiagnosticsRoutes(app, management);
  registerConfigurationBackupRoutes(app, dependencies);
  registerModerationRoutes(app, dependencies);
  registerDiagnosticsRoutes(app, dependencies);
  registerAlertRoutes(app, dependencies);
  registerAssetRoutes(app, dependencies);
  if (dependencies.musicArtworkService !== undefined && dependencies.musicRuntimeCoordinator !== undefined) {
    registerMusicArtworkRoutes(app, { ...dependencies, musicArtworkService: dependencies.musicArtworkService, musicRuntimeCoordinator: dependencies.musicRuntimeCoordinator });
  }
  if (dependencies.mediaPreviewService !== undefined) registerAssetPreviewRoutes(app, { ...dependencies, mediaPreviewService: dependencies.mediaPreviewService });
  registerOverlayRoutes(app, { ...dependencies, webShellRenderer });
  registerOverlayModuleRoutes(app, dependencies);
  registerOverlayOutputManagementRoutes(app, dependencies);
  registerPlaybackRoutes(app, dependencies);
  registerPlaybackOperationsRoutes(app, dependencies);
  registerScreenEffectRoutes(app, dependencies);
  registerTimerRoutes(app, dependencies);
  if (dependencies.dataOverlayService !== undefined) registerDataOverlayRoutes(app, { ...dependencies, dataOverlayService: dependencies.dataOverlayService });
  registerTimerAutomationRoutes(app, dependencies);
  registerAutomationPairingRoutes(app, dependencies);
  registerAutomationControlRoutes(app, dependencies);
  if (dependencies.videos !== undefined) registerVideoRoutes(app, { ...dependencies, videos: dependencies.videos });
  registerTtsRoutes(app, dependencies);
  registerTwitchAuthRoutes(app, dependencies);
  registerTwitchEventSubRoutes(app, dependencies);
  registerTwitchRewardCatalogRoutes(app, dependencies);
  registerStreamerBotSubscriptionRoutes(app, dependencies);
  registerConfigRoutes(app, dependencies);

  return app;
}
function registerServerErrorHandler(app: FastifyInstance, dependencies: BaseServerAppOptions): void {
  const generateServerErrorId = dependencies.generateServerErrorId ?? (() => `err_${randomUUID()}`);
  const logServerError = dependencies.serverErrorLogger ?? defaultServerErrorLogger;

  app.setErrorHandler((error, request, reply) => {
    const mapped = mapDomainError(error, "global");
    if (mapped !== undefined) return reply.status(mapped.statusCode).send(mapped.body);
    const response = toServerErrorResponse(error);
    const errorId = generateServerErrorId();
    const requestId = String(request.id);

    logServerError({
      errorId,
      requestId,
      code: response.code,
      statusCode: response.statusCode,
      method: request.method,
      url: request.url,
      error
    });

    return reply.status(response.statusCode).send({
      error: {
        code: response.code,
        id: errorId,
        message: response.message
      }
    });
  });
}

function toServerErrorResponse(error: unknown): { readonly statusCode: number; readonly code: string; readonly message: string } {
  if (error instanceof HttpResponseError) {
    return {
      statusCode: error.statusCode,
      code: error.code,
      message: error.safeMessage
    };
  }

  return {
    statusCode: 500,
    code: "INTERNAL_SERVER_ERROR",
    message: "A server error occurred. Use the error ID to find details in backend logs."
  };
}

function defaultServerErrorLogger(entry: ServerErrorLogEntry): void {
  const redactor = createRedactor();
  console.error(
    `[${entry.errorId}] ${entry.code} ${entry.method} ${redactor.redactText(entry.url)} request=${entry.requestId} status=${entry.statusCode}`,
    entry.error
  );
}
