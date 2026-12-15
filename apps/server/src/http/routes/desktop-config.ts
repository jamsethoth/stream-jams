import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { DesktopConfigService } from "../../config/desktop-config-service.js";
import { mapDomainErrors } from "../domain-error-table.js";

export interface DesktopConfigRouteDependencies {
  readonly desktopConfigService: DesktopConfigService;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}

export function registerDesktopConfigRoutes(app: FastifyInstance, dependencies: DesktopConfigRouteDependencies): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];
  app.get("/config/desktop", { preHandler }, () => dependencies.desktopConfigService.getConfig());
  app.patch("/config/desktop", { preHandler }, mapDomainErrors("desktop-config", (request) =>
    dependencies.desktopConfigService.updateConfig(request.body)));
}
