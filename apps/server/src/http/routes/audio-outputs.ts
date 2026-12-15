import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { AudioOutputService } from "../../modules/audio/audio-output-service.js";
import { AudioOutputError } from "../../modules/audio/audio-output-error.js";
import { mapDomainErrors } from "../domain-error-table.js";
import { readParam } from "./management-route-errors.js";

export interface AudioOutputRouteDependencies {
  readonly audioOutputService: AudioOutputService;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}

export function registerAudioOutputRoutes(app: FastifyInstance, dependencies: AudioOutputRouteDependencies): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];
  const service = dependencies.audioOutputService;
  app.get("/audio/routes", { preHandler }, () => ({ routes: service.listRoutes() }));
  app.get("/audio/devices", { preHandler }, () => service.getDevices());
  app.get("/audio/status", { preHandler }, () => service.getStatus());
  app.post("/audio/routes", { preHandler }, mapDomainErrors("audio-outputs", async (request, reply) => {
    const route = await service.createRoute(request.body);
    return reply.status(201).send(route);
  }));
  app.patch("/audio/routes/:routeId", { preHandler }, mapDomainErrors("audio-outputs", request =>
    service.updateRoute(readParam(request.params, "routeId"), request.body)));
  app.delete("/audio/routes/:routeId", { preHandler }, mapDomainErrors("audio-outputs", async (request, reply) => {
    await service.deleteRoute(readParam(request.params, "routeId"));
    return reply.status(204).send();
  }));
  app.post("/audio/routes/:routeId/test", { preHandler }, mapDomainErrors("audio-outputs", request =>
    service.testRoute(readParam(request.params, "routeId"), request.body)));
  app.post("/audio/retry", { preHandler }, mapDomainErrors("audio-outputs", async (request, reply) => {
    if (!isEmptyBody(request.body)) {
      throw new AudioOutputError(400, "INVALID_AUDIO_RETRY_INPUT", "The audio retry request is invalid.", "Remove unsupported request fields and retry.");
    }
    await service.retry();
    return reply.status(204).send();
  }));
}

function isEmptyBody(candidate: unknown): boolean {
  return candidate === undefined || (
    typeof candidate === "object" && candidate !== null && !Array.isArray(candidate) && Object.keys(candidate).length === 0
  );
}
