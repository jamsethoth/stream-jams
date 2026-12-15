import {
  InvalidMediaImportError,
  DefaultAssetValidator,
  defaultAssetValidationPolicy,
  normalizeAssetMimeType,
  type AssetRepository,
  type MediaImportPipeline,
  type OverlayAccessService,
  type OverlayAccessKey,
  type OverlayRouteAccessRequest
} from "@stream-jams/core";
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import { AssetFileChangedError, AssetStreamCapacityError, AssetFileNotFoundError, AssetPathTraversalError, type LocalAssetStore } from "../../modules/assets/local-asset-store.js";
import type { AssetLibraryService } from "../../modules/assets/asset-library-service.js";
import { musicAssetCompatible } from "../../modules/assets/asset-library-service.js";
import { canvasImageReplacementReason } from "../../modules/assets/sqlite-asset-repository.js";
import type { MediaPreviewService } from "../../modules/assets/media-preview-service.js";
import {
  createOverlayAuthPreHandler,
  parseOverlayTargetProfileQuery
} from "../middleware/overlay-auth.js";
import { sendHttpError } from "../errors.js";
import { LocalManagementRateLimiter } from "../middleware/local-management-rate-limit.js";
import { sendMediaFile } from "../media-response.js";
import { readModuleOverlayParams, readUnifiedOverlayParams } from "./overlay-route-params.js";
import { isTimerAssetCompatible } from "../../modules/timers/timer-asset-role.js";
import { randomUUID } from "node:crypto";
import { MediaCapacityError, MediaUnavailableError, type LocalMediaService } from "../../modules/assets/local-media-service.js";

export interface AssetRouteDependencies {
  readonly assetRepository: Pick<AssetRepository, "list" | "findById">;
  readonly mediaImportPipeline: Pick<MediaImportPipeline, "importMedia">;
  readonly assetStore: Pick<LocalAssetStore, "openRead">;
  readonly localMediaService?: LocalMediaService;
  readonly assetLibraryService?: Pick<AssetLibraryService, "registerAsset" | "getChangeImpact" | "completeReplacement">;
  readonly mediaPreviewService?: Pick<MediaPreviewService, "invalidateAsset">;
  readonly onAssetReplaced?: (assetId: string) => Promise<void>;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
  readonly overlayAccessService?: Pick<OverlayAccessService, "verifyRouteAccess">;
  readonly authorizeDataOverlayAsset?: (access: OverlayRouteAccessRequest, assetId: string) => Promise<boolean | null>;
}

const importContentType = "application/octet-stream";
const maximumAssetImportBodyBytes = Math.max(
  defaultAssetValidationPolicy.image.maxSizeBytes,
  defaultAssetValidationPolicy.gif.maxSizeBytes,
  defaultAssetValidationPolicy.video.maxSizeBytes,
  defaultAssetValidationPolicy.audio.maxSizeBytes
);

export function registerAssetRoutes(app: FastifyInstance, dependencies: AssetRouteDependencies): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];

  const media = dependencies.localMediaService;
  if (media !== undefined) {
    app.get("/media/:handle", async (request, reply) => {
      reply.header("referrer-policy", "no-referrer").header("cache-control", "no-store");
      try {
        const handle = String((request.params as { handle?: string }).handle ?? "");
        const context = media.resolveForDelivery(handle);
        return await sendMediaFile(request, reply, context.reader, context.record, context.signal);
      } catch (error) {
        if (error instanceof MediaCapacityError) return sendHttpError(reply, 503, { code: "MEDIA_CAPACITY", message: error.message });
        if (error instanceof AssetStreamCapacityError) return sendHttpError(reply, 503, { code: "MEDIA_STREAM_CAPACITY", message: "Media stream capacity exhausted" });
        if (error instanceof MediaUnavailableError || error instanceof AssetFileNotFoundError || error instanceof AssetFileChangedError || error instanceof AssetPathTraversalError) {
          return sendHttpError(reply, 404, { code: "MEDIA_UNAVAILABLE", message: "Media reference unavailable" });
        }
        throw error;
      }
    });
  }

  if (!app.hasContentTypeParser(importContentType)) {
    app.addContentTypeParser(importContentType, { parseAs: "buffer" }, (_request, body, done) => {
      done(null, body);
    });
  }

  app.get("/assets", { preHandler }, async () => dependencies.assetRepository.list());

  app.post("/assets/import", { preHandler, bodyLimit: maximumAssetImportBodyBytes }, async (request, reply) => {
    const importRequest = parseImportRequest(request.body, request.headers);
    if (importRequest === null) {
      return sendHttpError(reply, 400, {
        code: "INVALID_ASSET_IMPORT_REQUEST",
        message: "Asset import requires file name, MIME type, and bytes"
      });
    }

    try {
      const record = await mutateMedia(dependencies, async () => {
        const imported = await dependencies.mediaImportPipeline.importMedia(importRequest);
        await dependencies.assetLibraryService?.registerAsset(imported);
        return imported;
      });
      return reply.status(201).send(record);
    } catch (error) {
      if (error instanceof InvalidMediaImportError) {
        return sendHttpError(reply, 400, {
          code: "INVALID_ASSET_IMPORT",
          message: error.reason
        });
      }

      throw error;
    }
  });

  const assetLibraryService = dependencies.assetLibraryService;
  if (assetLibraryService !== undefined) {
    app.post("/assets/:assetId/replace", { preHandler, bodyLimit: maximumAssetImportBodyBytes }, async (request, reply) => {
      let replacedAssetId: string | null = null;
      const result = await mutateMedia(dependencies, async () => {
      const assetId = readAssetId(request.params);
      const existing = await dependencies.assetRepository.findById(assetId);
      if (existing === null) {
        return sendHttpError(reply, 404, { code: "ASSET_NOT_FOUND", message: "Asset not found" });
      }
      const importRequest = parseImportRequest(request.body, request.headers);
      if (importRequest === null) {
        return sendHttpError(reply, 400, {
          code: "INVALID_ASSET_IMPORT_REQUEST",
          message: "Asset replacement requires file name, MIME type, and bytes"
        });
      }
      const impact = await assetLibraryService.getChangeImpact(assetId);
      if (impact.requiresConfirmation && readSingleHeader(request.headers["x-stream-jams-confirm-impact"]) !== "true") {
        return reply.status(409).send({
          error: {
            code: "ASSET_REPLACEMENT_CONFIRMATION_REQUIRED",
            message: "Review affected usages and confirm the global replacement."
          },
          impact
        });
      }
      try {
        const validation = new DefaultAssetValidator().validate({ ...importRequest, sizeBytes: importRequest.bytes.byteLength });
        if (!validation.accepted || validation.mediaType === null) {
          throw new InvalidMediaImportError(validation.reason ?? "Invalid media import");
        }
        const mediaType = validation.mediaType;
        if (impact.owners.length > 0 && (existing.mediaType === "font") !== (mediaType === "font")) {
          throw new InvalidMediaImportError("Replacement must preserve font compatibility for saved usages.");
        }
        if (impact.owners.some(owner => owner.moduleId === "timers" && !isTimerAssetCompatible(owner.usageRole ?? "", mediaType))) {
          throw new InvalidMediaImportError("Replacement media is incompatible with an existing timer icon or audio cue.");
        }
        if (impact.owners.some(owner => owner.moduleId === "music" && !musicAssetCompatible(
          { usageRole: owner.usageRole === "branding" ? "branding" : "title-font" },
          { mediaType, mimeType: normalizeAssetMimeType(importRequest.mimeType, importRequest.originalFileName) }
        ))) {
          throw new InvalidMediaImportError("Replacement media is incompatible with an existing Music brand or font.");
        }
        if (mediaType !== "image" && impact.owners.some(owner => owner.moduleId === "data-overlays")) {
          throw new InvalidMediaImportError(canvasImageReplacementReason);
        }
        const replacement = await dependencies.mediaImportPipeline.importMedia({ ...importRequest, assetId });
        await assetLibraryService.completeReplacement(existing, replacement);
        replacedAssetId = assetId;
        return replacement;
      } catch (error) {
        if (error instanceof InvalidMediaImportError) {
          return sendHttpError(reply, 400, { code: "INVALID_ASSET_REPLACEMENT", message: error.reason });
        }
        throw error;
      }
      });
      // Release strict preview grants after the serialized media mutation has committed.
      if (replacedAssetId !== null) {
        const assetId = replacedAssetId;
        for (const refresh of [
          () => dependencies.mediaPreviewService?.invalidateAsset(assetId),
          () => dependencies.onAssetReplaced?.(assetId)
        ]) {
          try {
            await refresh();
          } catch (error) {
            request.log.warn({ err: error, assetId }, "Asset replacement committed, but a post-commit refresh failed");
          }
        }
      }
      return result;
    });
  }

  app.get("/assets/:assetId/file", { preHandler }, async (request, reply) => {
    const assetId = readAssetId(request.params);
    const record = await dependencies.assetRepository.findById(assetId);
    if (record === null) {
      return sendHttpError(reply, 404, {
        code: "ASSET_NOT_FOUND",
        message: "Asset not found"
      });
    }

    try {
      return await sendOwnedAssetMedia(request, reply, dependencies, record);
    } catch (error) {
      if (error instanceof AssetFileChangedError || error instanceof AssetStreamCapacityError) {
        return sendHttpError(reply, error instanceof AssetStreamCapacityError ? 503 : 409, {
          code: error instanceof AssetStreamCapacityError ? "MEDIA_STREAM_CAPACITY" : "ASSET_FILE_CHANGED",
          message: error.message
        });
      }
      if (error instanceof AssetPathTraversalError) {
        return sendHttpError(reply, 400, {
          code: "ASSET_STORAGE_PATH_INVALID",
          message: "Asset storage path is invalid"
        });
      }

      if (error instanceof MediaCapacityError) return sendHttpError(reply, 503, { code: "MEDIA_CAPACITY", message: error.message });
      if (error instanceof AssetFileNotFoundError || error instanceof MediaUnavailableError) {
        return sendHttpError(reply, 404, {
          code: "ASSET_FILE_NOT_FOUND",
          message: "Asset file not found"
        });
      }

      throw error;
    }
  });

  if (dependencies.overlayAccessService !== undefined) {
    registerOverlayAssetRoutes(app, {
      assetRepository: dependencies.assetRepository,
      assetStore: dependencies.assetStore,
      ...(dependencies.localMediaService === undefined ? {} : { localMediaService: dependencies.localMediaService }),
      ...(dependencies.authorizeDataOverlayAsset === undefined ? {} : { authorizeDataOverlayAsset: dependencies.authorizeDataOverlayAsset }),
      overlayAccessService: dependencies.overlayAccessService
    });
  }
}

function registerOverlayAssetRoutes(
  app: FastifyInstance,
  dependencies: Pick<AssetRouteDependencies, "assetRepository" | "assetStore" | "localMediaService" | "authorizeDataOverlayAsset"> & {
    readonly overlayAccessService: Pick<OverlayAccessService, "verifyRouteAccess">;
  }
): void {
  const authorizedAccess = new WeakMap<FastifyRequest, OverlayRouteAccessRequest>();
  const onAuthorized = (request: FastifyRequest, record: OverlayAccessKey, rawKey: string): void => {
    authorizedAccess.set(request, {
      overlayId: record.overlayId,
      moduleId: record.moduleId,
      scope: record.scope,
      purpose: record.purpose,
      targetProfileId: record.targetProfileId ?? null,
      rawKey
    });
  };
  // Only refused requests (bad keys, unknown assets) spend the shared budget: every local overlay
  // comes from 127.0.0.1 and re-fetches no-store media, so counting successes would throttle busy streams.
  const limiter = new LocalManagementRateLimiter({ maxRequests: 600, windowMs: 60_000 });
  const rateLimitPreHandler: preHandlerHookHandler = async (request, reply) => {
    const retryAfterSeconds = limiter.exhaustedFor({ clientId: request.ip, routeId: "overlay-assets" });
    if (retryAfterSeconds !== null) {
      reply.header("retry-after", String(retryAfterSeconds));
      return sendHttpError(reply, 429, { code: "OVERLAY_ASSET_RATE_LIMITED", message: "Too many overlay asset requests" });
    }
    reply.raw.once("finish", () => {
      if (reply.statusCode >= 400 && reply.statusCode < 500 && reply.statusCode !== 429) limiter.consume({ clientId: request.ip, routeId: "overlay-assets" });
    });
  };
  const modulePreHandler = createOverlayAuthPreHandler({
    overlayAccessService: dependencies.overlayAccessService,
    resolveAccessRequest: resolveModuleOverlayAccessRequest,
    onAuthorized
  });
  const unifiedPreHandler = createOverlayAuthPreHandler({
    overlayAccessService: dependencies.overlayAccessService,
    resolveAccessRequest: resolveUnifiedOverlayAccessRequest,
    onAuthorized
  });

  app.get("/overlay/modules/:moduleId/:purpose/:overlayKey/assets/:assetId", { preHandler: [rateLimitPreHandler, modulePreHandler] }, async (request, reply) =>
    sendOverlayAsset(request, reply, dependencies, authorizedAccess.get(request))
  );
  app.get("/overlay/unified/:purpose/:overlayKey/assets/:assetId", { preHandler: [rateLimitPreHandler, unifiedPreHandler] }, async (request, reply) =>
    sendOverlayAsset(request, reply, dependencies, authorizedAccess.get(request))
  );
}

async function sendOverlayAsset(
  request: FastifyRequest,
  reply: FastifyReply,
  dependencies: Pick<AssetRouteDependencies, "assetRepository" | "assetStore" | "localMediaService" | "authorizeDataOverlayAsset">,
  access: OverlayRouteAccessRequest | undefined
) {
  if (access === undefined) return sendOverlayAssetNotFound(reply);
  const assetId = readAssetId(request.params);
  if (access.moduleId === "data-overlays") {
    if (dependencies.authorizeDataOverlayAsset === undefined || await dependencies.authorizeDataOverlayAsset(access, assetId) !== true) return sendOverlayAssetNotFound(reply);
  } else if (access.scope === "unified" && dependencies.authorizeDataOverlayAsset !== undefined) {
    if (await dependencies.authorizeDataOverlayAsset(access, assetId) === false) return sendOverlayAssetNotFound(reply);
  }
  const version = (request.query as { version?: unknown }).version;
  if (version !== undefined && dependencies.localMediaService !== undefined) {
    try {
      if (typeof version !== "string") throw new MediaUnavailableError();
      const moduleId = access.moduleId;
      const owner = `http:${randomUUID()}`;
      const record = await dependencies.localMediaService.acquireVersion(owner, assetId, version, moduleId);
      try {
        const context = dependencies.localMediaService.context(owner, record.id);
        return await sendMediaFile(request, reply, context.reader, context.record, context.signal);
      } finally { await dependencies.localMediaService.release(owner); }
    } catch (error) {
      if (error instanceof MediaCapacityError) return sendHttpError(reply, 503, { code: "MEDIA_CAPACITY", message: error.message });
        if (error instanceof AssetStreamCapacityError) return sendHttpError(reply, 503, { code: "MEDIA_STREAM_CAPACITY", message: error.message });
      if (error instanceof MediaUnavailableError || error instanceof AssetPathTraversalError || error instanceof AssetFileNotFoundError || error instanceof AssetFileChangedError) return sendOverlayAssetNotFound(reply);
      throw error;
    }
  }
  const record = await dependencies.assetRepository.findById(assetId);
  if (record === null) {
    return sendOverlayAssetNotFound(reply);
  }

  try {
    return await sendOwnedAssetMedia(request, reply, dependencies, record);
  } catch (error) {
    if (error instanceof MediaCapacityError) return sendHttpError(reply, 503, { code: "MEDIA_CAPACITY", message: error.message });
        if (error instanceof AssetStreamCapacityError) return sendHttpError(reply, 503, { code: "MEDIA_STREAM_CAPACITY", message: error.message });
    if (error instanceof AssetPathTraversalError || error instanceof AssetFileNotFoundError || error instanceof AssetFileChangedError || error instanceof MediaUnavailableError) {
      return sendOverlayAssetNotFound(reply);
    }

    throw error;
  }
}

async function sendOwnedAssetMedia(request: FastifyRequest, reply: FastifyReply, dependencies: Pick<AssetRouteDependencies, "assetStore" | "localMediaService">, record: import("@stream-jams/core").AssetRecord): Promise<FastifyReply> {
  const media = dependencies.localMediaService;
  if (media === undefined) return sendMediaFile(request, reply, dependencies.assetStore, record);
  const owner = `http:${randomUUID()}`;
  await media.acquire(owner, [record.id]);
  try {
    const context = media.context(owner, record.id);
    return await sendMediaFile(request, reply, context.reader, context.record, context.signal);
  } finally { await media.release(owner); }
}

function mutateMedia<T>(dependencies: Pick<AssetRouteDependencies, "localMediaService">, work: () => Promise<T>): Promise<T> {
  return dependencies.localMediaService === undefined ? work() : dependencies.localMediaService.mutate(work);
}

function sendOverlayAssetNotFound(reply: FastifyReply): FastifyReply {
  return sendHttpError(reply, 404, {
    code: "OVERLAY_ASSET_NOT_FOUND",
    message: "Overlay asset not found"
  });
}

function parseImportRequest(
  body: unknown,
  headers: Record<string, string | string[] | undefined>
): { readonly originalFileName: string; readonly mimeType: string; readonly bytes: Uint8Array } | null {
  const originalFileName = readSingleHeader(headers["x-stream-jams-file-name"]);
  const mimeType = readSingleHeader(headers["x-stream-jams-mime-type"]);
  if (originalFileName === null || mimeType === null || !Buffer.isBuffer(body)) {
    return null;
  }

  return {
    originalFileName,
    mimeType,
    bytes: new Uint8Array(body)
  };
}

function readSingleHeader(value: string | string[] | undefined): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }

  return value;
}

function readAssetId(params: unknown): string {
  return String((params as { readonly assetId?: string }).assetId ?? "");
}

function resolveModuleOverlayAccessRequest(request: FastifyRequest): OverlayRouteAccessRequest | null {
  const params = readModuleOverlayParams(request.params);
  const profile = parseOverlayTargetProfileQuery(request.query, true);
  if (params.moduleId === "" || params.overlayKey === "" || params.purpose === null || !profile.valid) {
    return null;
  }

  return {
    overlayId: "default",
    moduleId: params.moduleId,
    purpose: params.purpose,
    scope: "module",
    targetProfileId: profile.targetProfileId,
    rawKey: params.overlayKey
  };
}

function resolveUnifiedOverlayAccessRequest(request: FastifyRequest): OverlayRouteAccessRequest | null {
  const params = readUnifiedOverlayParams(request.params);
  const profile = parseOverlayTargetProfileQuery(request.query, false);
  if (params.overlayKey === "" || params.purpose === null || !profile.valid) {
    return null;
  }

  return {
    overlayId: "default",
    moduleId: null,
    purpose: params.purpose,
    scope: "unified",
    targetProfileId: null,
    rawKey: params.overlayKey
  };
}
