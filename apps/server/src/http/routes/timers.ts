import { timerDefinitionInputSchema, timerAdjustmentSchema, type TimerCommandResult } from "@stream-jams/core";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { mapDomainErrors } from "../domain-error-table.js";
import type { TimerManagementService } from "../../modules/timers/timer-management-service.js";
import type { TimerRuntimeCoordinator } from "../../modules/timers/timer-runtime-coordinator.js";
import type { TimerAutomationCredentialService } from "../../modules/timers/timer-automation-credential-service.js";
import type { OutputReadinessService } from "../../modules/overlays/output-readiness-service.js";

export interface TimerRouteDependencies {
  readonly timerManagementService: Pick<TimerManagementService,
    "listDefinitions" | "getDefinition" | "createDefinition" | "updateDefinition" | "deleteDefinition">;
  readonly timerRuntimeCoordinator: Pick<TimerRuntimeCoordinator,
    "listStates" | "start" | "pause" | "resume" | "stop" | "restart" | "adjust">;
  readonly timerAutomationCredentialService: Pick<TimerAutomationCredentialService,
    "status" | "createOrRotate" | "revoke">;
  readonly outputReadinessService: Pick<OutputReadinessService, "listTimerBrowserSources">;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}

const commands = ["start", "pause", "resume", "stop", "restart"] as const;

export function registerTimerRoutes(app: FastifyInstance, dependencies: TimerRouteDependencies): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];
  app.get("/timers", { preHandler }, async () => dependencies.timerManagementService.listDefinitions());
  app.get("/timers/state", { preHandler }, async () => dependencies.timerRuntimeCoordinator.listStates());
  app.post("/timers/:timerId/adjust", { preHandler }, mapDomainErrors("timers", async (request) => {
    const id = readTimerId(request.params);
    dependencies.timerManagementService.getDefinition(id);
    return await dependencies.timerRuntimeCoordinator.adjust(id, timerAdjustmentSchema.parse(request.body));
  }));
  app.get("/timers/browser-sources", { preHandler }, async (request) =>
    dependencies.outputReadinessService.listTimerBrowserSources(`http://${request.headers.host ?? "127.0.0.1"}`));
  app.get("/timers/automation-credential", { preHandler }, async () => dependencies.timerAutomationCredentialService.status());
  app.post("/timers/automation-credential/rotate", { preHandler }, mapDomainErrors("timers", async (request, reply) => {
    readEmptyBody(request.body);
    return reply.status(201).send(dependencies.timerAutomationCredentialService.createOrRotate());
  }));
  app.delete("/timers/automation-credential", { preHandler }, async (_request, reply) => {
    dependencies.timerAutomationCredentialService.revoke();
    return reply.status(204).send();
  });
  app.get("/timers/:timerId", { preHandler }, mapDomainErrors("timers", async (request) =>
    dependencies.timerManagementService.getDefinition(readTimerId(request.params))));
  app.post("/timers", { preHandler }, mapDomainErrors("timers", async (request, reply) =>
    reply.status(201).send(dependencies.timerManagementService.createDefinition(timerDefinitionInputSchema.parse(request.body)))));
  app.put("/timers/:timerId", { preHandler }, mapDomainErrors("timers", async (request) =>
    dependencies.timerManagementService.updateDefinition(readTimerId(request.params), timerDefinitionInputSchema.parse(request.body))));
  app.delete("/timers/:timerId", { preHandler }, mapDomainErrors("timers", async (request, reply) => {
    dependencies.timerManagementService.deleteDefinition(readTimerId(request.params));
    return reply.status(204).send();
  }));
  for (const command of commands) {
    app.post(`/timers/:timerId/${command}`, { preHandler }, mapDomainErrors("timers", async (request) => {
      readEmptyBody(request.body);
      const timerId = readTimerId(request.params);
      dependencies.timerManagementService.getDefinition(timerId);
      const result: TimerCommandResult = await dependencies.timerRuntimeCoordinator[command](timerId);
      return result;
    }));
  }
}

export function readTimerId(params: unknown): string {
  const value = (params as { readonly timerId?: unknown }).timerId;
  if (typeof value !== "string" || value.length === 0 || value.length > 120 || !/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new TypeError("Invalid timer ID");
  }
  return value;
}

export function readEmptyBody(body: unknown): void {
  if (body === undefined || body === null) return;
  if (typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 0) {
    throw new TypeError("Timer command body must be absent or an empty object");
  }
}
