import type { OverlayModuleConfigService, OverlayModuleRegistry } from "@stream-jams/core";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { mapDomainErrors } from "../domain-error-table.js";
import { sendHttpError } from "../errors.js";

export interface OverlayModuleRouteDependencies {
  readonly overlayModuleRegistry: Pick<OverlayModuleRegistry, "listModules">;
  readonly overlayModuleConfigService: Pick<
    OverlayModuleConfigService,
    "getModuleConfig" | "saveModuleConfig" | "setModuleEnabled"
  >;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}

export function registerOverlayModuleRoutes(app: FastifyInstance, dependencies: OverlayModuleRouteDependencies): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];

  app.get("/overlay-modules", { preHandler }, async () =>
    dependencies.overlayModuleRegistry.listModules().map(serializeModuleDefinition)
  );

  app.get("/overlay-modules/:moduleId/config", { preHandler }, mapDomainErrors("overlay-modules", async (request) =>
    await dependencies.overlayModuleConfigService.getModuleConfig(readModuleId(request.params))));

  app.put("/overlay-modules/:moduleId/config", { preHandler }, mapDomainErrors("overlay-modules", async (request, reply) => {
    const payload = parseConfigPayload(request.body);
    if (payload === null) {
      return sendHttpError(reply, 400, {
        code: "INVALID_OVERLAY_MODULE_CONFIG_REQUEST",
        message: "Invalid overlay module config request"
      });
    }

    return await dependencies.overlayModuleConfigService.saveModuleConfig({
      moduleId: readModuleId(request.params),
      enabled: payload.enabled,
      config: payload.config
    });
  }));

  app.patch("/overlay-modules/:moduleId/enabled", { preHandler }, mapDomainErrors("overlay-modules", async (request, reply) => {
    const payload = parseEnabledPayload(request.body);
    if (payload === null) {
      return sendHttpError(reply, 400, {
        code: "INVALID_OVERLAY_MODULE_ENABLED_REQUEST",
        message: "Invalid overlay module enabled request"
      });
    }

    return await dependencies.overlayModuleConfigService.setModuleEnabled(readModuleId(request.params), payload.enabled);
  }));
}

function readModuleId(params: unknown): string {
  return String((params as { readonly moduleId?: string }).moduleId ?? "");
}

function parseConfigPayload(body: unknown): { readonly enabled: boolean; readonly config: unknown } | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const candidate = body as { readonly enabled?: unknown; readonly config?: unknown };
  if (typeof candidate.enabled !== "boolean" || !("config" in candidate)) {
    return null;
  }

  return {
    enabled: candidate.enabled,
    config: candidate.config
  };
}

function parseEnabledPayload(body: unknown): { readonly enabled: boolean } | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const candidate = body as { readonly enabled?: unknown };
  if (typeof candidate.enabled !== "boolean") {
    return null;
  }

  return {
    enabled: candidate.enabled
  };
}

function serializeModuleDefinition<TModule extends { readonly configSchema?: unknown }>(
  moduleDefinition: TModule
): Omit<TModule, "configSchema"> {
  const serializableModuleDefinition = { ...moduleDefinition };
  Reflect.deleteProperty(serializableModuleDefinition, "configSchema");
  return serializableModuleDefinition;
}
