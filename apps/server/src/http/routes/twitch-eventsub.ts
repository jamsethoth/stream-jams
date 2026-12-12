import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { TwitchEventSource } from "../../modules/twitch/twitch-event-source.js";

export interface TwitchEventSubRouteDependencies {
  readonly twitchEventSubStatusService: Pick<TwitchEventSource, "getStatus">;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}

export function registerTwitchEventSubRoutes(app: FastifyInstance, dependencies: TwitchEventSubRouteDependencies): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];

  app.get("/twitch/eventsub/status", { preHandler }, async () => dependencies.twitchEventSubStatusService.getStatus());
}
